package com.reinasleo.api.service;

import com.reinasleo.api.client.CreatePaymentRequest;
import com.reinasleo.api.client.YooKassaAmount;
import com.reinasleo.api.client.YooKassaApiException;
import com.reinasleo.api.client.YooKassaClient;
import com.reinasleo.api.client.YooKassaConfirmationRequest;
import com.reinasleo.api.client.YooKassaPaymentResponse;
import com.reinasleo.api.client.YooKassaReceipt;
import com.reinasleo.api.client.YooKassaReceiptCustomer;
import com.reinasleo.api.client.YooKassaReceiptItem;
import com.reinasleo.api.config.YooKassaProperties;
import com.reinasleo.api.dto.CheckoutAddressRequest;
import com.reinasleo.api.dto.CheckoutItemRequest;
import com.reinasleo.api.dto.CheckoutRequest;
import com.reinasleo.api.dto.CheckoutResponse;
import com.reinasleo.api.exception.BadRequestException;
import com.reinasleo.api.exception.CheckoutDisabledException;
import com.reinasleo.api.exception.ConflictException;
import com.reinasleo.api.exception.NotFoundException;
import com.reinasleo.api.exception.OutOfStockException;
import com.reinasleo.api.model.Order;
import com.reinasleo.api.model.OrderItem;
import com.reinasleo.api.model.OrderState;
import com.reinasleo.api.model.Payment;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.MarketplacePriceRepository;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.PaymentRepository;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.service.storefront.MarketplacePriceLookup;
import com.reinasleo.api.service.storefront.VariantPriceCalculator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * On-site checkout (Wave 4B): валидация корзины против products/product_models
 * (цена ТОЛЬКО из БД), резервирование стока в короткой TX1, внешний вызов
 * YooKassa ВНЕ БД-транзакции с фискальным чеком 54-ФЗ, и фиксация Payment в
 * короткой TX2. При ошибке провайдера выполняется компенсация (возврат стока,
 * очистка idempotency_key/hash, переход DRAFT -> CANCELLED).
 */
@Service
public class CheckoutService {

    private static final Logger log = LoggerFactory.getLogger(CheckoutService.class);

    static final String PROVIDER = "YOOKASSA";
    // chk_payments_status (V25): значения, которые может вернуть YooKassa на create.
    private static final Set<String> ALLOWED_PAYMENT_STATUSES =
            Set.of("pending", "waiting_for_capture", "succeeded", "canceled");
    private static final Pattern IDEMPOTENCY_KEY_PATTERN =
            Pattern.compile("^[A-Za-z0-9_.:-]{1,64}$");
    private static final int MAX_CONFIRMATION_URL_LENGTH = 2048;
    private static final Set<OrderState> TERMINAL_IDEMPOTENCY_STATES = Set.of(
            OrderState.CANCELLED,
            OrderState.PAYMENT_FAILED,
            OrderState.REFUNDED,
            OrderState.RETURNED,
            OrderState.EXPIRED_PICKUP,
            OrderState.DELIVERED
    );

    private static final int MAX_DESCRIPTION_LENGTH = 128;

    private final ProductRepository productRepository;
    private final ProductModelRepository productModelRepository;
    private final OrderRepository orderRepository;
    private final PaymentRepository paymentRepository;
    private final MarketplacePriceRepository marketplacePrices;
    private final VariantPriceCalculator priceCalculator;
    private final OrderStateService orderStateService;
    private final OrderStockService orderStockService;
    private final YooKassaClient yooKassaClient;
    private final YooKassaProperties properties;
    private final TransactionTemplate transactionTemplate;

    public CheckoutService(ProductRepository productRepository,
                           ProductModelRepository productModelRepository,
                           OrderRepository orderRepository,
                           PaymentRepository paymentRepository,
                           MarketplacePriceRepository marketplacePrices,
                           VariantPriceCalculator priceCalculator,
                           OrderStateService orderStateService,
                           OrderStockService orderStockService,
                           YooKassaClient yooKassaClient,
                           YooKassaProperties properties,
                           TransactionTemplate transactionTemplate) {
        this.productRepository = productRepository;
        this.productModelRepository = productModelRepository;
        this.orderRepository = orderRepository;
        this.paymentRepository = paymentRepository;
        this.marketplacePrices = marketplacePrices;
        this.priceCalculator = priceCalculator;
        this.orderStateService = orderStateService;
        this.orderStockService = orderStockService;
        this.yooKassaClient = yooKassaClient;
        this.properties = properties;
        this.transactionTemplate = transactionTemplate;
    }

    public CheckoutResponse createOrder(CheckoutRequest request, User userOrNull) {
        return createOrder(request, userOrNull, null);
    }

    public CheckoutResponse createOrder(CheckoutRequest request, User userOrNull, String idempotencyKey) {
        if (!properties.enabled()) {
            throw new CheckoutDisabledException();
        }

        String normalizedKey = normalizeIdempotencyKey(idempotencyKey);
        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);
        String resolvedLocale = resolveLocale(request.locale());
        List<CheckoutItemRequest> sortedItems = sortItems(request.items());
        String requestHash = computeRequestHash(request, userOrNull, normalizedEmail, resolvedLocale, sortedItems);

        // Phase 0: fast idempotency check in a short TX before locking products.
        if (normalizedKey != null) {
            CheckoutResponse existingResponse = transactionTemplate.execute(tx ->
                    orderRepository.findByIdempotencyKey(normalizedKey)
                            .map(existing -> resolveIdempotentOrder(existing, requestHash))
                            .orElse(null));
            if (existingResponse != null) {
                return existingResponse;
            }
        }

        // Phase 1: lock products, validate model/sizes/price/stock, decrement stock, save DRAFT order.
        Phase1Result phase1;
        try {
            phase1 = transactionTemplate.execute(tx ->
                    reserveOrder(request, userOrNull, normalizedKey, normalizedEmail, resolvedLocale, sortedItems, requestHash));
        } catch (DataIntegrityViolationException e) {
            if (normalizedKey != null) {
                CheckoutResponse raced = transactionTemplate.execute(tx ->
                        orderRepository.findByIdempotencyKey(normalizedKey)
                                .map(existing -> resolveIdempotentOrder(existing, requestHash))
                                .orElse(null));
                if (raced != null) {
                    return raced;
                }
            }
            throw e;
        }

        if (phase1 == null) {
            throw new IllegalStateException("Checkout reservation transaction returned null");
        }
        if (phase1.idempotentResponse() != null) {
            return phase1.idempotentResponse();
        }

        ReservedOrder reserved = phase1.reservedOrder();

        // Phase 2: external HTTP call to YooKassa OUTSIDE any DB transaction.
        YooKassaPaymentResponse created;
        String confirmationUrl;
        try {
            created = yooKassaClient.createPayment(buildPaymentRequest(reserved), reserved.orderId());
            confirmationUrl = (created == null || created.confirmation() == null)
                    ? null
                    : created.confirmation().confirmationUrl();
            if (created == null || created.id() == null || created.id().isBlank()
                    || confirmationUrl == null || confirmationUrl.isBlank()) {
                throw new YooKassaApiException("YooKassa create response missing id or confirmation_url", 0);
            }
            if (!confirmationUrl.startsWith("https://")
                    || confirmationUrl.length() > MAX_CONFIRMATION_URL_LENGTH) {
                throw new YooKassaApiException("YooKassa confirmation_url is invalid", 0);
            }
        } catch (RuntimeException e) {
            compensateFailedDraft(reserved.orderId());
            throw e;
        }

        // Phase 3: persist Payment and transition DRAFT -> AWAITING_PAYMENT in short TX2.
        String finalPaymentId = created.id();
        String finalPaymentStatus = normalizeStatus(created.status());
        String finalConfirmationUrl = confirmationUrl;
        transactionTemplate.executeWithoutResult(tx -> {
            Order order = orderRepository.findByIdForUpdate(reserved.orderId()).orElse(null);
            if (order == null || OrderState.fromDbValue(order.getStatus()) != OrderState.DRAFT) {
                log.error("Order {} no longer in draft state after payment creation (status={})",
                        reserved.orderId(), order == null ? "missing" : order.getStatus());
                throw new YooKassaApiException("Order no longer in draft state after payment creation", 0);
            }

            Payment payment = new Payment(order, PROVIDER, finalPaymentId, reserved.total(), finalPaymentStatus);
            payment.setConfirmationUrl(finalConfirmationUrl);
            payment.setMetadata(Map.of("idempotenceKey", reserved.orderId().toString()));
            paymentRepository.save(payment);

            orderStateService.transition(order, OrderState.AWAITING_PAYMENT);
            order.setPaymentStatus(payment.getStatus());
            orderRepository.save(order);
        });

        log.info("Checkout order {} created: payment {} status={} total={}",
                reserved.orderId(), finalPaymentId, finalPaymentStatus, reserved.total());
        return new CheckoutResponse(reserved.orderId(), finalConfirmationUrl);
    }

    private Phase1Result reserveOrder(CheckoutRequest request,
                                      User userOrNull,
                                      String normalizedKey,
                                      String normalizedEmail,
                                      String resolvedLocale,
                                      List<CheckoutItemRequest> sortedItems,
                                      String requestHash) {
        if (normalizedKey != null) {
            var existing = orderRepository.findByIdempotencyKey(normalizedKey);
            if (existing.isPresent()) {
                return new Phase1Result(null, resolveIdempotentOrder(existing.get(), requestHash));
            }
        }

        Set<String> uniqueProductIds = sortedItems.stream()
                .map(CheckoutItemRequest::productId)
                .collect(Collectors.toCollection(TreeSet::new));

        Map<String, Product> lockedProducts = new HashMap<>(uniqueProductIds.size());
        for (String productId : uniqueProductIds) {
            Product product = productRepository.findByIdForUpdate(productId)
                    .filter(Product::isActive)
                    .orElseThrow(() -> new NotFoundException("product_not_found"));
            lockedProducts.put(productId, product);
        }

        Set<UUID> modelIds = lockedProducts.values().stream()
                .map(Product::getModelId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<UUID, ProductModel> modelsById = modelIds.isEmpty()
                ? Map.of()
                : productModelRepository.findAllById(modelIds).stream()
                        .collect(Collectors.toMap(ProductModel::getId, m -> m));

        for (Product product : lockedProducts.values()) {
            if (product.getModelId() != null) {
                ProductModel model = modelsById.get(product.getModelId());
                if (model == null || !model.isActive()) {
                    throw new NotFoundException("product_not_found");
                }
            }
        }

        MarketplacePriceLookup prices = MarketplacePriceLookup.from(
                marketplacePrices.findByProductIdIn(new ArrayList<>(uniqueProductIds)));

        Map<String, Integer> totalQtyByProduct = new TreeMap<>();
        for (CheckoutItemRequest item : sortedItems) {
            totalQtyByProduct.merge(item.productId(), item.qty(), Integer::sum);
        }

        BigDecimal total = BigDecimal.ZERO;
        List<BigDecimal> unitPrices = new ArrayList<>(sortedItems.size());
        List<ReceiptLine> receiptLines = new ArrayList<>(sortedItems.size());
        for (CheckoutItemRequest item : sortedItems) {
            Product product = lockedProducts.get(item.productId());
            ProductModel model = product.getModelId() == null ? null : modelsById.get(product.getModelId());
            String[] effectiveSizes = model != null ? model.getSizes() : product.getSizes();
            validateSize(effectiveSizes, item.size());

            BigDecimal unitPrice = priceCalculator.compute(product, prices).shownPrice();
            if (unitPrice == null || unitPrice.compareTo(BigDecimal.ZERO) <= 0) {
                throw new BadRequestException("product_not_for_sale");
            }

            unitPrices.add(unitPrice);
            receiptLines.add(new ReceiptLine(product.getTitle(), item.qty(), unitPrice));
            total = total.add(unitPrice.multiply(BigDecimal.valueOf(item.qty())));
        }

        if (total.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BadRequestException("product_not_for_sale");
        }

        for (Map.Entry<String, Integer> entry : totalQtyByProduct.entrySet()) {
            String productId = entry.getKey();
            int totalQty = entry.getValue();
            Product product = lockedProducts.get(productId);
            if (totalQty > product.getStockQuantity()) {
                throw new OutOfStockException(product.getId(), totalQty, product.getStockQuantity());
            }
            product.setStockQuantity(product.getStockQuantity() - totalQty);
            productRepository.save(product);
        }

        Order order = buildOrder(request, userOrNull, total, normalizedEmail, normalizedKey, requestHash);
        for (int i = 0; i < sortedItems.size(); i++) {
            CheckoutItemRequest item = sortedItems.get(i);
            Product product = lockedProducts.get(item.productId());
            order.getItems().add(new OrderItem(order, product, item.size(), item.qty(), unitPrices.get(i)));
        }
        Order saved = orderRepository.saveAndFlush(order);
        return new Phase1Result(
                new ReservedOrder(saved.getId(), total, normalizedEmail, resolvedLocale, List.copyOf(receiptLines)),
                null);
    }

    private CheckoutResponse resolveIdempotentOrder(Order existing, String requestHash) {
        String existingHash = existing.getIdempotencyRequestHash();
        if (existingHash == null || !MessageDigest.isEqual(
                existingHash.getBytes(StandardCharsets.UTF_8),
                requestHash.getBytes(StandardCharsets.UTF_8))) {
            throw new ConflictException("idempotency_key_conflict");
        }
        OrderState state = OrderState.fromDbValue(existing.getStatus());
        if (state == OrderState.DRAFT) {
            throw new ConflictException("checkout_in_progress");
        }
        if (TERMINAL_IDEMPOTENCY_STATES.contains(state)) {
            throw new ConflictException("idempotency_key_conflict");
        }
        return paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(existing.getId())
                .map(Payment::getConfirmationUrl)
                .filter(url -> url != null && !url.isBlank())
                .map(url -> new CheckoutResponse(existing.getId(), url))
                .orElseThrow(() -> new ConflictException("idempotency_key_conflict"));
    }

    private void compensateFailedDraft(UUID orderId) {
        try {
            transactionTemplate.executeWithoutResult(tx -> {
                Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
                if (order == null || OrderState.fromDbValue(order.getStatus()) != OrderState.DRAFT) {
                    return;
                }
                orderStockService.releaseStockIfHeld(order);
                order.setIdempotencyKey(null);
                order.setIdempotencyRequestHash(null);
                orderStateService.transition(order, OrderState.CANCELLED);
                orderRepository.save(order);
            });
        } catch (RuntimeException compensationError) {
            log.error("Failed to compensate draft order {} after YooKassa error", orderId, compensationError);
        }
    }

    private static String normalizeIdempotencyKey(String idempotencyKey) {
        if (idempotencyKey == null) {
            return null;
        }
        String trimmed = idempotencyKey.trim();
        if (!IDEMPOTENCY_KEY_PATTERN.matcher(trimmed).matches()) {
            throw new BadRequestException("invalid_idempotency_key");
        }
        return trimmed;
    }

    private static String resolveLocale(String locale) {
        if (locale == null || locale.isBlank()) {
            return "ru";
        }
        return locale.trim().toLowerCase(Locale.ROOT);
    }

    private static List<CheckoutItemRequest> sortItems(List<CheckoutItemRequest> items) {
        return items.stream()
                .sorted(Comparator.comparing(CheckoutItemRequest::productId)
                        .thenComparing(item -> item.size() == null ? "" : item.size())
                        .thenComparingInt(CheckoutItemRequest::qty))
                .toList();
    }

    private static String computeRequestHash(CheckoutRequest request,
                                             User userOrNull,
                                             String normalizedEmail,
                                             String resolvedLocale,
                                             List<CheckoutItemRequest> sortedItems) {
        StringBuilder sb = new StringBuilder(256);
        String ownerScope = userOrNull != null ? "user:" + userOrNull.getId() : "guest";
        appendField(sb, ownerScope);
        appendField(sb, normalizedEmail);
        appendField(sb, request.phone().trim());
        appendField(sb, trimOrEmpty(request.name()));

        CheckoutAddressRequest addr = request.deliveryAddress();
        appendField(sb, trimOrEmpty(addr.city()));
        appendField(sb, trimOrEmpty(addr.street()));
        appendField(sb, trimOrEmpty(addr.house()));
        appendField(sb, trimOrEmpty(addr.apartment()));
        appendField(sb, trimOrEmpty(addr.comment()));
        appendField(sb, resolvedLocale);

        appendField(sb, String.valueOf(sortedItems.size()));
        for (CheckoutItemRequest item : sortedItems) {
            appendField(sb, item.productId());
            appendField(sb, item.size() == null ? "" : item.size());
            appendField(sb, String.valueOf(item.qty()));
        }

        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(sb.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm unavailable", e);
        }
    }

    private static void appendField(StringBuilder sb, String value) {
        String safe = value == null ? "" : value;
        sb.append(safe.length()).append(':').append(safe).append(';');
    }

    private static String trimOrEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static void validateSize(String[] sizes, String size) {
        if (sizes == null || sizes.length == 0) {
            return;
        }
        if (size == null || Arrays.stream(sizes).noneMatch(size::equals)) {
            throw new BadRequestException("invalid_size");
        }
    }

    private static Order buildOrder(CheckoutRequest request,
                                    User userOrNull,
                                    BigDecimal total,
                                    String normalizedEmail,
                                    String normalizedKey,
                                    String requestHash) {
        Order order = new Order(userOrNull, total);
        // Начальное состояние DRAFT — это seed нового заказа, не transition;
        // все дальнейшие смены статуса идут через OrderStateService.
        order.setStatus(OrderState.DRAFT.toDbValue());
        order.setStockReleased(false);
        order.setIdempotencyKey(normalizedKey);
        order.setIdempotencyRequestHash(normalizedKey != null ? requestHash : null);
        order.setCustomerEmail(normalizedEmail);
        order.setCustomerPhone(request.phone());
        order.setCustomerName(request.name());
        order.setDeliveryAddress(addressSnapshot(request.deliveryAddress()));
        return order;
    }

    private static Map<String, Object> addressSnapshot(CheckoutAddressRequest address) {
        // Snapshot в orders.delivery_address JSONB (V24) — заказ исторический
        // документ, адрес не меняется при редактировании профиля.
        Map<String, Object> snapshot = new HashMap<>();
        snapshot.put("city", address.city());
        snapshot.put("street", address.street());
        snapshot.put("house", address.house());
        if (address.apartment() != null && !address.apartment().isBlank()) {
            snapshot.put("apartment", address.apartment());
        }
        if (address.comment() != null && !address.comment().isBlank()) {
            snapshot.put("comment", address.comment());
        }
        return snapshot;
    }

    private CreatePaymentRequest buildPaymentRequest(ReservedOrder reserved) {
        List<YooKassaReceiptItem> receiptItems = reserved.receiptLines().stream()
                .map(line -> YooKassaReceiptItem.commodity(
                        truncate(line.title()),
                        line.quantity(),
                        YooKassaAmount.rub(line.unitPrice()),
                        properties.vatCode()))
                .toList();
        return new CreatePaymentRequest(
                YooKassaAmount.rub(reserved.total()),
                true,
                YooKassaConfirmationRequest.redirect(
                        properties.returnUrlBase() + "/" + reserved.locale()
                                + "/checkout/result?orderId=" + reserved.orderId()),
                truncate("Заказ REINASLEO " + reserved.orderId()),
                Map.of("orderId", reserved.orderId().toString()),
                new YooKassaReceipt(
                        new YooKassaReceiptCustomer(reserved.customerEmail()),
                        receiptItems,
                        properties.taxSystemCode()));
    }

    private static String normalizeStatus(String status) {
        if (status != null && ALLOWED_PAYMENT_STATUSES.contains(status)) {
            return status;
        }
        log.warn("Unexpected YooKassa payment status on create: {}; storing as pending", status);
        return "pending";
    }

    private static String truncate(String s) {
        if (s == null) return "";
        return s.length() <= MAX_DESCRIPTION_LENGTH ? s : s.substring(0, MAX_DESCRIPTION_LENGTH);
    }

    private record ReceiptLine(String title, int quantity, BigDecimal unitPrice) { }

    private record ReservedOrder(
            UUID orderId,
            BigDecimal total,
            String customerEmail,
            String locale,
            List<ReceiptLine> receiptLines
    ) { }

    private record Phase1Result(ReservedOrder reservedOrder, CheckoutResponse idempotentResponse) { }
}
