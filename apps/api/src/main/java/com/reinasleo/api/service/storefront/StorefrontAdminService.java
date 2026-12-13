package com.reinasleo.api.service.storefront;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.reinasleo.api.dto.admin.storefront.StorefrontDraftSummary;
import com.reinasleo.api.dto.admin.storefront.StorefrontModelRequest;
import com.reinasleo.api.dto.admin.storefront.StorefrontSectionRequest;
import com.reinasleo.api.dto.admin.storefront.StorefrontSetItemRequest;
import com.reinasleo.api.dto.admin.storefront.StorefrontSetRequest;
import com.reinasleo.api.exception.BadRequestException;
import com.reinasleo.api.service.BelowCostGuard;
import com.reinasleo.api.exception.NotFoundException;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.ProductSet;
import com.reinasleo.api.model.StorefrontSection;
import com.reinasleo.api.repository.MarketplacePriceRepository;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.ProductSetItemRepository;
import com.reinasleo.api.repository.ProductSetRepository;
import com.reinasleo.api.repository.StorefrontSectionRepository;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.Validator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;


import java.util.Comparator;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Запись витрины. Правка уходит в черновик (`draft JSONB`), публикация
 * переносит её в колонки и черновик очищает.
 *
 * Черновик и публикация ходят одной дорогой: обе собирают из черновика ТОТ ЖЕ
 * DTO, что приходит в ручку записи (через {@link StorefrontDraftMerge#merge}),
 * и прогоняют через него ТЕ ЖЕ правила валидации. «Слить и сохранить» вслепую
 * запрещено: JSONB не проверяет ничего, и опечатка иначе доедет до витрины.
 *
 * Кэши здесь НЕ сбрасываются: сброс внутри транзакции лёг бы до коммита, и
 * параллельный публичный запрос перезалил бы в Caffeine докоммитные данные на
 * пять минут. Этим занимается контроллер после возврата — см. StorefrontCaches.
 */
@Service
public class StorefrontAdminService {

    private static final Logger log = LoggerFactory.getLogger(StorefrontAdminService.class);

    private final ProductModelRepository models;
    private final ProductRepository products;
    private final ProductSetRepository sets;
    private final ProductSetItemRepository setItems;
    private final StorefrontSectionRepository sections;
    private final MarketplacePriceRepository marketplacePrices;
    private final StorefrontMapping mapping;
    private final StorefrontMediaCleaner mediaCleaner;
    private final Validator validator;
    private final BelowCostGuard belowCost;

    public StorefrontAdminService(ProductModelRepository models, ProductRepository products, ProductSetRepository sets,
                                  ProductSetItemRepository setItems, StorefrontSectionRepository sections,
                                  MarketplacePriceRepository marketplacePrices, StorefrontMapping mapping,
                                  StorefrontMediaCleaner mediaCleaner, Validator validator,
                                  BelowCostGuard belowCost) {
        this.models = models;
        this.products = products;
        this.sets = sets;
        this.setItems = setItems;
        this.sections = sections;
        this.marketplacePrices = marketplacePrices;
        this.mapping = mapping;
        this.mediaCleaner = mediaCleaner;
        this.validator = validator;
        this.belowCost = belowCost;
    }

    /** Один запрос под цены ВСЕХ вариантов модели — см. MarketplacePriceLookup про то, зачем не по одному. */
    private MarketplacePriceLookup pricesFor(List<Product> variants) {
        if (variants.isEmpty()) {
            return MarketplacePriceLookup.empty();
        }
        List<String> ids = variants.stream().map(Product::getId).toList();
        return MarketplacePriceLookup.from(marketplacePrices.findByProductIdIn(ids));
    }

    // =========================================================== блоки витрины

    @Transactional
    public StorefrontSectionRequest saveSectionDraft(UUID id, String patchJson) {
        StorefrontSection section = section(id);
        StorefrontSectionRequest published = mapping.published(section);
        Set<String> before = mediaOfCurrentDraft(published, section.getDraft(), StorefrontSectionRequest.class,
                mapping::media);

        DraftResult<StorefrontSectionRequest> result = mergeIncomingDraft(
                "section", id, published, section.getDraft(), patchJson, StorefrontSectionRequest.class, m -> {});

        section.setDraft(result.accumulated().toString());
        sections.saveAndFlush(section);
        mediaCleaner.forget(before);
        return result.merged();
    }

    @Transactional
    public StorefrontSectionRequest publishSection(UUID id) {
        StorefrontSection section = section(id);
        StorefrontSectionRequest published = mapping.published(section);
        if (section.getDraft() == null) {
            return published;
        }
        StorefrontSectionRequest merged = validated(
                StorefrontDraftMerge.merge(published, section.getDraft(), StorefrontSectionRequest.class));

        Set<String> replaced = mapping.media(published);
        mapping.apply(merged, section);
        section.setDraft(null);
        sections.saveAndFlush(section);
        mediaCleaner.forget(replaced);
        return merged;
    }

    @Transactional
    public StorefrontSectionRequest discardSectionDraft(UUID id) {
        StorefrontSection section = section(id);
        StorefrontSectionRequest published = mapping.published(section);
        Set<String> abandoned = mediaOfCurrentDraft(published, section.getDraft(), StorefrontSectionRequest.class,
                mapping::media);

        section.setDraft(null);
        sections.saveAndFlush(section);
        mediaCleaner.forget(abandoned);
        return published;
    }

    // =========================================================== модели и их варианты

    /**
     * Карточка целиком глазами панели редактора: опубликованное с наложенным
     * черновиком, ТОЙ ЖЕ функцией слияния, что у предпросмотра и публикации.
     *
     * Отдельная ручка нужна из-за наличия: `stock_quantity` в публичном ответе
     * витрины нет и быть не должно — покупателю остаток не показываем, — а поле
     * «наличие» обязано открываться с текущим значением, а не пустым.
     *
     * Нечитаемый черновик здесь НЕ отказ: иначе карточку со сломанным
     * черновиком нельзя было бы даже открыть, чтобы починить. Отдаём
     * опубликованное — ровно как предпросмотр, который рядом ставит маркер.
     */
    @Transactional(readOnly = true)
    public StorefrontModelRequest model(UUID id, boolean withDraft) {
        ProductModel model = model(id);
        List<Product> variants = products.findByModelIdOrderBySortOrderAsc(id);
        StorefrontModelRequest published = mapping.published(model, variants, pricesFor(variants));
        if (!withDraft || model.getDraft() == null) {
            return published;
        }
        try {
            return StorefrontDraftMerge.merge(published, model.getDraft(), StorefrontModelRequest.class);
        } catch (RuntimeException e) {
            return published;
        }
    }

    @Transactional
    public StorefrontModelRequest saveModelDraft(UUID id, String patchJson) {
        ProductModel model = model(id);
        List<Product> variants = products.findByModelIdOrderBySortOrderAsc(id);
        StorefrontModelRequest published = mapping.published(model, variants, pricesFor(variants));
        Set<String> before = mediaOfCurrentDraft(published, model.getDraft(), StorefrontModelRequest.class,
                mapping::media);

        DraftResult<StorefrontModelRequest> result = mergeIncomingDraft(
                "model", id, published, model.getDraft(), patchJson, StorefrontModelRequest.class,
                merged -> rejectUnknownVariants(merged, variants));

        model.setDraft(result.accumulated().toString());
        models.saveAndFlush(model);
        mediaCleaner.forget(before);
        return result.merged();
    }

    /**
     * Правка цветового варианта. Черновик варианта живёт ВНУТРИ черновика своей
     * модели под ключом `products.id` — владелец правит карточку целиком и жмёт
     * «Опубликовать» один раз, а черновик на отдельной строке разъехался бы, и
     * на витрине оказалась бы половина правки.
     */
    @Transactional
    public StorefrontModelRequest saveVariantDraft(String productId, String patchJson) {
        Product variant = products.findById(productId)
                .orElseThrow(() -> new NotFoundException("variant_not_found"));
        if (variant.getModelId() == null) {
            throw new BadRequestException("variant_has_no_model");
        }
        ObjectNode variantPatch = StorefrontDraftMerge.readPatch(patchJson);
        ObjectNode wrapped = variantPatch.objectNode();
        wrapped.putObject("variants").set(productId, variantPatch);
        // Вызов внутри класса минует прокси Spring, но транзакция уже открыта
        // этим методом, а @CacheEvict на черновике и не нужен: публичный ответ
        // черновик не меняет.
        return saveModelDraft(variant.getModelId(), wrapped.toString());
    }

    @Transactional
    public StorefrontModelRequest publishModel(UUID id) {
        ProductModel model = model(id);
        List<Product> variants = products.findByModelIdOrderBySortOrderAsc(id);
        StorefrontModelRequest published = mapping.published(model, variants, pricesFor(variants));
        if (model.getDraft() == null) {
            return published;
        }
        StorefrontModelRequest merged = validated(
                StorefrontDraftMerge.merge(published, model.getDraft(), StorefrontModelRequest.class));
        rejectUnknownVariants(merged, variants);

        // ЗАПРЕТ СТОИТ ЗДЕСЬ, А НЕ НА СОХРАНЕНИИ ЧЕРНОВИКА, и это решение.
        // Черновик цену не пишет — он копится в model.draft и покупателю не
        // виден; «продавать ниже себестоимости» начинается ровно тут, на
        // публикации. Отказывать раньше значило бы мешать владельцу набирать
        // карточку: один патч несёт и тексты, и кадры, и отказ по цене унёс бы
        // с собой всё остальное.
        //
        // Проверяем ДО mapping.apply: иначе отказ пришёл бы поверх уже
        // изменённых строк вариантов.
        belowCost.verify(belowCostCandidates(merged));

        Set<String> replaced = mapping.media(published);
        mapping.apply(merged, model, variants.stream().collect(Collectors.toMap(Product::getId, Function.identity())));
        model.setDraft(null);
        models.saveAndFlush(model);
        products.saveAllAndFlush(variants);
        mediaCleaner.forget(replaced);
        return merged;
    }

    @Transactional
    public StorefrontModelRequest discardModelDraft(UUID id) {
        ProductModel model = model(id);
        List<Product> variants = products.findByModelIdOrderBySortOrderAsc(id);
        StorefrontModelRequest published = mapping.published(model, variants, pricesFor(variants));
        Set<String> abandoned = mediaOfCurrentDraft(published, model.getDraft(), StorefrontModelRequest.class,
                mapping::media);

        model.setDraft(null);
        models.saveAndFlush(model);
        mediaCleaner.forget(abandoned);
        return published;
    }

    // =========================================================== образы

    @Transactional
    public StorefrontSetRequest saveSetDraft(UUID id, String patchJson) {
        ProductSet set = set(id);
        StorefrontSetRequest published = mapping.published(set, setItems.findBySetIdOrderByPositionAsc(id));
        Set<String> before = mediaOfCurrentDraft(published, set.getDraft(), StorefrontSetRequest.class, mapping::media);

        DraftResult<StorefrontSetRequest> result = mergeIncomingDraft(
                "set", id, published, set.getDraft(), patchJson, StorefrontSetRequest.class,
                this::rejectUnknownSetItems);

        set.setDraft(result.accumulated().toString());
        sets.saveAndFlush(set);
        mediaCleaner.forget(before);
        return result.merged();
    }

    @Transactional
    public StorefrontSetRequest publishSet(UUID id) {
        ProductSet set = set(id);
        StorefrontSetRequest published = mapping.published(set, setItems.findBySetIdOrderByPositionAsc(id));
        if (set.getDraft() == null) {
            return published;
        }
        StorefrontSetRequest merged = validated(
                StorefrontDraftMerge.merge(published, set.getDraft(), StorefrontSetRequest.class));
        rejectUnknownSetItems(merged);

        Set<String> replaced = mapping.media(published);
        mapping.apply(merged, set);
        set.setDraft(null);
        sets.saveAndFlush(set);
        // Состав образа правится списком целиком: старые строки уходят, новые
        // приходят. UNIQUE (set_id, product_id) не даёт слить их в одну запись.
        setItems.deleteBySetId(id);
        setItems.flush();
        setItems.saveAllAndFlush(mapping.itemsOf(id, merged));
        mediaCleaner.forget(replaced);
        return merged;
    }

    @Transactional
    public StorefrontSetRequest discardSetDraft(UUID id) {
        ProductSet set = set(id);
        StorefrontSetRequest published = mapping.published(set, setItems.findBySetIdOrderByPositionAsc(id));
        Set<String> abandoned = mediaOfCurrentDraft(published, set.getDraft(), StorefrontSetRequest.class,
                mapping::media);

        set.setDraft(null);
        sets.saveAndFlush(set);
        mediaCleaner.forget(abandoned);
        return published;
    }

    // =========================================================== что лежит в черновиках

    @Transactional(readOnly = true)
    public List<StorefrontDraftSummary> drafts() {
        List<StorefrontDraftSummary> summaries = new ArrayList<>();
        for (StorefrontSection s : sections.findByDraftIsNotNull()) {
            summaries.add(new StorefrontDraftSummary("section", s.getId().toString(), s.getSlug(),
                    changedFields(s.getDraft())));
        }
        for (ProductModel m : models.findByDraftIsNotNull()) {
            summaries.add(new StorefrontDraftSummary("model", m.getId().toString(), m.getSlug(),
                    changedFields(m.getDraft())));
        }
        for (ProductSet s : sets.findByDraftIsNotNull()) {
            summaries.add(new StorefrontDraftSummary("set", s.getId().toString(), s.getKey(),
                    changedFields(s.getDraft())));
        }
        summaries.sort(Comparator.comparing(StorefrontDraftSummary::kind).thenComparing(StorefrontDraftSummary::key));
        return summaries;
    }

    private static List<String> changedFields(String draftJson) {
        try {
            List<String> paths = new ArrayList<>();
            collectPaths(StorefrontDraftMerge.readPatch(draftJson), "", paths);
            return paths;
        } catch (RuntimeException ex) {
            log.warn("Failed to parse storefront draft in drafts summary: {}", ex.getMessage());
            return List.of();
        }
    }

    private static void collectPaths(JsonNode node, String prefix, List<String> out) {
        for (Iterator<Map.Entry<String, JsonNode>> it = node.fields(); it.hasNext(); ) {
            Map.Entry<String, JsonNode> field = it.next();
            String path = prefix.isEmpty() ? field.getKey() : prefix + "." + field.getKey();
            if (field.getValue().isObject() && field.getValue().size() > 0) {
                collectPaths(field.getValue(), path, out);
            } else {
                out.add(path);
            }
        }
    }

    // =========================================================== общее

    /**
     * Цены всех цветовых вариантов модели на проверку разом.
     *
     * Путь поля — `variants[<id>].price`, тот же вид, в каком его отдаёт
     * проверка полей: витрина по нему подсветит именно тот вариант, а не
     * карточку целиком.
     *
     * Названием служит имя цвета: у модели все варианты называются одинаково,
     * и «Платье «Лея»» в трёх отказах подряд не сказало бы, какой поправить.
     */
    private static List<BelowCostGuard.Candidate> belowCostCandidates(StorefrontModelRequest merged) {
        List<BelowCostGuard.Candidate> out = new ArrayList<>();
        merged.variants().forEach((id, v) -> {
            if (v.price() != null) {
                String label = (v.colorNameRu() == null || v.colorNameRu().isBlank()) ? id : v.colorNameRu();
                out.add(new BelowCostGuard.Candidate(id, "variants[" + id + "].price", v.price(), label));
            }
        });
        return out;
    }

    private <T> T validated(T dto) {
        Set<ConstraintViolation<T>> violations = validator.validate(dto);
        if (!violations.isEmpty()) {
            // ConstraintViolationException уже разбирает RestExceptionHandler в
            // 400 со списком полей — прямая запись отвечает ровно так же.
            throw new ConstraintViolationException(violations);
        }
        return dto;
    }

    private record DraftResult<T>(ObjectNode accumulated, T merged) {}

    private <T> DraftResult<T> mergeIncomingDraft(String kind, UUID id, T published, String existingDraft,
                                                  String patchJson, Class<T> type,
                                                  java.util.function.Consumer<T> extraCheck) {
        ObjectNode patch = StorefrontDraftMerge.readPatch(patchJson);
        ObjectNode accumulated;
        if (existingDraft == null || existingDraft.isBlank()) {
            accumulated = StorefrontDraftMerge.accumulate(null, patch);
        } else {
            try {
                accumulated = StorefrontDraftMerge.accumulate(existingDraft, patch);
            } catch (RuntimeException ex) {
                log.warn("Corrupt {} draft {} ignored during accumulate; using incoming patch: {}",
                        kind, id, ex.getMessage());
                accumulated = StorefrontDraftMerge.accumulate(null, patch);
            }
        }
        try {
            T merged = StorefrontDraftMerge.merge(published, accumulated.toString(), type);
            extraCheck.accept(merged);
            return new DraftResult<>(accumulated, validated(merged));
        } catch (RuntimeException ex) {
            if (existingDraft != null && !existingDraft.isBlank()
                    && isExistingDraftStructurallyBroken(published, existingDraft, type, extraCheck)) {
                log.warn("Existing {} draft {} failed structural check; recovering with incoming patch: {}",
                        kind, id, ex.getMessage());
                ObjectNode fresh = StorefrontDraftMerge.accumulate(null, patch);
                T merged = StorefrontDraftMerge.merge(published, fresh.toString(), type);
                extraCheck.accept(merged);
                return new DraftResult<>(fresh, validated(merged));
            }
            throw ex;
        }
    }

    private static <T> boolean isExistingDraftStructurallyBroken(T published, String existingDraft, Class<T> type,
                                                                 java.util.function.Consumer<T> extraCheck) {
        try {
            T existingMerged = StorefrontDraftMerge.merge(published, existingDraft, type);
            extraCheck.accept(existingMerged);
            return false;
        } catch (RuntimeException ignored) {
            return true;
        }
    }

    /**
     * Медиа, на которые ссылается витрина с учётом ЕЩЁ НЕ УБРАННОГО черновика.
     * Список кандидатов на уборку: то, что после правки не найдётся нигде,
     * удалит {@link StorefrontMediaCleaner}.
     */
    private <T> Set<String> mediaOfCurrentDraft(T published, String draftJson, Class<T> type,
                                                Function<T, Set<String>> media) {
        Set<String> urls = new LinkedHashSet<>(media.apply(published));
        if (draftJson != null) {
            try {
                urls.addAll(media.apply(StorefrontDraftMerge.merge(published, draftJson, type)));
            } catch (RuntimeException ex) {
                log.warn("Failed to inspect existing draft media; keeping published media only: {}", ex.getMessage());
            }
        }
        return urls;
    }

    private void rejectUnknownVariants(StorefrontModelRequest merged, List<Product> variants) {
        Map<String, Product> known = variants.stream().collect(
                Collectors.toMap(Product::getId, Function.identity(), (a, b) -> a, LinkedHashMap::new));
        for (String id : merged.variants().keySet()) {
            if (!known.containsKey(id)) {
                throw new BadRequestException("unknown_variant:" + id);
            }
        }
    }

    private void rejectUnknownSetItems(StorefrontSetRequest merged) {
        List<String> ids = merged.items().stream().map(StorefrontSetItemRequest::productId).toList();
        if (ids.isEmpty()) {
            return;
        }
        Set<String> known = products.findAllById(ids).stream().map(Product::getId).collect(Collectors.toSet());
        Set<String> seen = new LinkedHashSet<>();
        for (String id : ids) {
            if (!known.contains(id)) {
                throw new BadRequestException("unknown_set_item:" + id);
            }
            // Дубликат ловим здесь же — UNIQUE (set_id, product_id) из V29 иначе
            // ответит пятисоткой драйвера вместо понятного отказа.
            if (!seen.add(id)) {
                throw new BadRequestException("duplicate_set_item:" + id);
            }
        }
    }

    private StorefrontSection section(UUID id) {
        return sections.findById(id).orElseThrow(() -> new NotFoundException("section_not_found"));
    }

    private ProductModel model(UUID id) {
        return models.findById(id).orElseThrow(() -> new NotFoundException("model_not_found"));
    }

    private ProductSet set(UUID id) {
        return sets.findById(id).orElseThrow(() -> new NotFoundException("set_not_found"));
    }
}
