package com.reinasleo.api.service;

import com.reinasleo.api.dto.SiteEventRequest;
import com.reinasleo.api.dto.SiteEventTypes;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.SiteEvent;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.SiteEventRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
public class SiteEventService {

    private static final Logger log = LoggerFactory.getLogger(SiteEventService.class);

    private final SiteEventRepository siteEventRepository;
    private final ProductRepository productRepository;
    private final ProductModelRepository productModelRepository;

    public SiteEventService(SiteEventRepository siteEventRepository,
                            ProductRepository productRepository,
                            ProductModelRepository productModelRepository) {
        this.siteEventRepository = siteEventRepository;
        this.productRepository = productRepository;
        this.productModelRepository = productModelRepository;
    }

    @Transactional
    public void recordBatch(List<SiteEventRequest> events, User requester) {
        Set<String> requestedProductIds = events.stream()
                .map(SiteEventRequest::productId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Set<String> existingProductIds = requestedProductIds.isEmpty()
                ? Set.of()
                : productRepository.findAllById(requestedProductIds).stream()
                        .map(Product::getId)
                        .collect(Collectors.toSet());

        Set<UUID> requestedModelIds = events.stream()
                .map(SiteEventRequest::modelId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Set<UUID> existingModelIds = requestedModelIds.isEmpty()
                ? Set.of()
                : productModelRepository.findAllById(requestedModelIds).stream()
                        .map(ProductModel::getId)
                        .collect(Collectors.toSet());

        for (SiteEventRequest req : events) {
            if (req.productId() != null && !existingProductIds.contains(req.productId())) {
                log.warn("Skipping site event {} referencing missing productId={}",
                        req.eventType(), req.productId());
                continue;
            }
            if (req.modelId() != null && !existingModelIds.contains(req.modelId())) {
                log.warn("Skipping site event {} referencing missing modelId={}",
                        req.eventType(), req.modelId());
                continue;
            }

            SiteEvent event = new SiteEvent();
            event.setEventType(req.eventType());
            event.setSessionKey(req.sessionKey());
            event.setProductId(req.productId());
            event.setModelId(req.modelId());
            event.setPath(req.path());
            event.setLocale(req.locale());
            event.setDevice(req.device());
            event.setMarketplace(req.marketplace());
            event.setReferrerHost("page_view".equals(req.eventType()) ? normalizeReferrerHost(req.referrerHost()) : null);
            // user_id is server-resolved from the authenticated principal, never
            // from the request body (the endpoint is public — trusting a
            // client-sent id would let anyone attribute events to any account).
            // Restricted further to event types that already require login:
            // views/clicks stay anonymous even for a signed-in visitor.
            boolean eligible = SiteEventTypes.REQUIRES_USER.contains(req.eventType());
            event.setUserId(eligible && requester != null ? requester.getId() : null);
            siteEventRepository.save(event);
        }
    }

    // Хост в виде a.b(.c…), строчными, без «www.»; 'direct' — как есть. Всё
    // прочее (пусто, схема, путь, порт, мусор) — NULL: источник неизвестен, но
    // просмотр засчитан.
    private static final Pattern HOST = Pattern.compile(
            "^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$");

    // Предел приёма аналитики (leo_analytics #217: host ≤100, иначе 422 на весь
    // день). Длиннее — почти наверняка мусор; обнуляется, а не обрезается:
    // обрезанный хост — уже чужой хост.
    static final int MAX_HOST = 100;

    static String normalizeReferrerHost(String raw) {
        if (raw == null) return null;
        String host = raw.trim().toLowerCase(Locale.ROOT);
        if (host.equals("direct")) return host;
        if (host.startsWith("www.")) host = host.substring(4);
        return host.length() <= MAX_HOST && HOST.matcher(host).matches() ? host : null;
    }
}
