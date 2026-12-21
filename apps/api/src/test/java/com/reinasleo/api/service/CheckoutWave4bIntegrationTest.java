package com.reinasleo.api.service;

import com.reinasleo.api.client.CreatePaymentRequest;
import com.reinasleo.api.client.YooKassaAmount;
import com.reinasleo.api.client.YooKassaApiException;
import com.reinasleo.api.client.YooKassaClient;
import com.reinasleo.api.client.YooKassaConfirmationResponse;
import com.reinasleo.api.client.YooKassaPaymentResponse;
import com.reinasleo.api.dto.CheckoutAddressRequest;
import com.reinasleo.api.dto.CheckoutItemRequest;
import com.reinasleo.api.dto.CheckoutRequest;
import com.reinasleo.api.dto.CheckoutResponse;
import com.reinasleo.api.dto.LoginResponse;
import com.reinasleo.api.dto.RegisterRequest;
import com.reinasleo.api.exception.BadRequestException;
import com.reinasleo.api.exception.ConflictException;
import com.reinasleo.api.exception.NotFoundException;
import com.reinasleo.api.model.Order;
import com.reinasleo.api.model.Payment;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.PaymentEventRepository;
import com.reinasleo.api.repository.PaymentRepository;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.UserRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * End-to-end Wave 4B checkout integration tests on H2 (MODE=PostgreSQL) with
 * real TransactionTemplate boundaries (NO @Transactional on test class).
 */
@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "yookassa.enabled=true",
        "yookassa.shop-id=test-shop",
        "yookassa.secret-key=test-secret"
})
class CheckoutWave4bIntegrationTest {

    private static final String PRODUCT_ID = "w4b-dress";
    private static final String GUEST_EMAIL = "w4b-guest@example.com";

    @MockitoBean private YooKassaClient yooKassaClient;
    @MockitoBean private VerificationService verificationService;

    @Autowired private CheckoutService checkoutService;
    @Autowired private PaymentWebhookService paymentWebhookService;
    @Autowired private OrderExpirationSweeper orderExpirationSweeper;
    @Autowired private AuthService authService;
    @Autowired private AdminProductService adminProductService;
    @Autowired private OrderRepository orderRepository;
    @Autowired private PaymentRepository paymentRepository;
    @Autowired private PaymentEventRepository paymentEventRepository;
    @Autowired private ProductRepository productRepository;
    @Autowired private ProductModelRepository productModelRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private TransactionTemplate transactionTemplate;
    @Autowired private EntityManager entityManager;

    private UUID modelId;

    @BeforeEach
    void setUp() {
        reset(yooKassaClient, verificationService);
        cleanUp();

        ProductModel model = new ProductModel();
        model.setModelKey(994_042);
        model.setSlug("w4b-silk-dress");
        model.setNameRu("Платье Wave 4B");
        model.setNameEn("Wave 4B Dress");
        model.setCategory("dresses");
        model.setDescRu("описание");
        model.setDescEn("desc");
        model.setCompositionRu("шёлк");
        model.setCompositionEn("silk");
        model.setCareRu("уход");
        model.setCareEn("care");
        model.setSizes(new String[]{"S", "M", "L"});
        model.setImage("/images/w4b.jpg");
        model.setActive(true);
        modelId = productModelRepository.save(model).getId();

        Product product = new Product();
        product.setId(PRODUCT_ID);
        product.setTitle("Wave 4B Silk Dress");
        product.setPrice(new BigDecimal("2500.00"));
        product.setCategory("dresses");
        product.setImage("/images/w4b.jpg");
        product.setImages("[]");
        product.setSizes(new String[]{"XL"}); // intentionally stale vs model.sizes
        product.setModelId(modelId);
        product.setStockQuantity(10);
        product.setActive(true);
        productRepository.save(product);
    }

    @AfterEach
    void cleanUp() {
        paymentEventRepository.deleteAll();
        paymentRepository.deleteAll();
        orderRepository.deleteAll();
        productRepository.findById(PRODUCT_ID).ifPresent(productRepository::delete);
        productModelRepository.findBySlug("w4b-silk-dress").ifPresent(productModelRepository::delete);
        userRepository.findByEmailIgnoreCase(GUEST_EMAIL).ifPresent(userRepository::delete);
    }

    private CheckoutRequest checkoutRequest(String size, int qty, String email) {
        return new CheckoutRequest(
                List.of(new CheckoutItemRequest(PRODUCT_ID, size, qty)),
                email,
                "+79991234567",
                "Анна Гость",
                new CheckoutAddressRequest("Москва", "Тверская", "1", "12", null),
                "ru");
    }

    private void stubYooKassaCreate(String paymentId, String confirmUrl) {
        when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenReturn(new YooKassaPaymentResponse(
                        paymentId,
                        "pending",
                        false,
                        new YooKassaAmount("5000.00", "RUB"),
                        new YooKassaConfirmationResponse("redirect", confirmUrl),
                        null,
                        Map.of()));
    }

    @Test
    void createPaymentRunsOutsideActiveDatabaseTransaction() {
        AtomicBoolean txActiveDuringHttp = new AtomicBoolean(true);
        when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenAnswer(inv -> {
                    txActiveDuringHttp.set(TransactionSynchronizationManager.isActualTransactionActive());
                    return new YooKassaPaymentResponse(
                            "yk-w4b-tx", "pending", false,
                            new YooKassaAmount("5000.00", "RUB"),
                            new YooKassaConfirmationResponse("redirect", "https://yookassa.ru/confirm/tx"),
                            null, Map.of());
                });

        CheckoutResponse response = checkoutService.createOrder(checkoutRequest("M", 2, GUEST_EMAIL), null, "w4b-tx-1");

        assertThat(txActiveDuringHttp).isFalse();
        assertThat(response.confirmationUrl()).isEqualTo("https://yookassa.ru/confirm/tx");
        assertThat(productRepository.findById(PRODUCT_ID).orElseThrow().getStockQuantity()).isEqualTo(8);
    }

    @Test
    void yooKassaFailureCompensatesStockAndCancelsDraftClearingIdempotencyKey() {
        when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenThrow(new YooKassaApiException("provider down", 502));

        assertThatThrownBy(() -> checkoutService.createOrder(checkoutRequest("M", 3, GUEST_EMAIL), null, "w4b-fail-1"))
                .isInstanceOf(YooKassaApiException.class);

        assertThat(productRepository.findById(PRODUCT_ID).orElseThrow().getStockQuantity()).isEqualTo(10);
        List<Order> allOrders = orderRepository.findAll();
        assertThat(allOrders).hasSize(1);
        Order failed = allOrders.get(0);
        assertThat(failed.getStatus()).isEqualTo("cancelled");
        assertThat(failed.isStockReleased()).isTrue();
        assertThat(failed.getIdempotencyKey()).isNull();
        assertThat(failed.getIdempotencyRequestHash()).isNull();
    }

    @Test
    void idempotencyKeyReplaysSameResponseAndRejectsDifferentPayload() {
        stubYooKassaCreate("yk-w4b-idem", "https://yookassa.ru/confirm/idem");
        CheckoutRequest req = checkoutRequest("M", 2, GUEST_EMAIL);

        CheckoutResponse first = checkoutService.createOrder(req, null, "w4b-idem-key");
        CheckoutResponse replay = checkoutService.createOrder(req, null, "w4b-idem-key");

        assertThat(replay.orderId()).isEqualTo(first.orderId());
        assertThat(replay.confirmationUrl()).isEqualTo(first.confirmationUrl());
        assertThat(productRepository.findById(PRODUCT_ID).orElseThrow().getStockQuantity()).isEqualTo(8);
        verify(yooKassaClient, times(1)).createPayment(any(CreatePaymentRequest.class), any(UUID.class));

        assertThatThrownBy(() -> checkoutService.createOrder(checkoutRequest("M", 1, GUEST_EMAIL), null, "w4b-idem-key"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");
        assertThatThrownBy(() -> checkoutService.createOrder(checkoutRequest("M", 2, "other@example.com"), null, "w4b-idem-key"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");

        // Obsolete confirmationUrl must never be returned once order is terminal/failed.
        Order existing = orderRepository.findById(first.orderId()).orElseThrow();
        existing.setStatus("cancelled");
        orderRepository.saveAndFlush(existing);
        assertThatThrownBy(() -> checkoutService.createOrder(req, null, "w4b-idem-key"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");

        existing.setStatus("payment_failed");
        orderRepository.saveAndFlush(existing);
        assertThatThrownBy(() -> checkoutService.createOrder(req, null, "w4b-idem-key"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");
    }

    @Test
    void guestCheckoutLeavesUsersUntouchedAllowsRegistrationAndShowsInAdminOrders() {
        long usersBefore = userRepository.count();
        stubYooKassaCreate("yk-w4b-guest", "https://yookassa.ru/confirm/guest");

        CheckoutResponse response = checkoutService.createOrder(checkoutRequest("M", 1, GUEST_EMAIL), null, "w4b-guest-1");

        Order order = orderRepository.findById(response.orderId()).orElseThrow();
        assertThat(order.getUser()).isNull();
        assertThat(userRepository.count()).isEqualTo(usersBefore);

        var recent = adminProductService.getRecentOrders();
        assertThat(recent).anySatisfy(r -> {
            assertThat(r.id()).isEqualTo(order.getId());
            assertThat(r.customerName()).isEqualTo("Анна Гость");
            assertThat(r.customerEmail()).isEqualTo(GUEST_EMAIL);
        });

        doNothing().when(verificationService).verifyCode(GUEST_EMAIL, "123456");
        LoginResponse registered = authService.register(new RegisterRequest(
                GUEST_EMAIL, "123456", "Анна", "Новая", "StrongPass1",
                LocalDate.of(1995, 5, 10), false, false, false, false, true));
        assertThat(registered.email()).isEqualTo(GUEST_EMAIL);
    }

    @Test
    void webhookSucceededOnCancelledOrderCommitsPaymentAndEventWithoutRollbackException() {
        stubYooKassaCreate("yk-w4b-norollback", "https://yookassa.ru/confirm/nr");
        CheckoutResponse response = checkoutService.createOrder(checkoutRequest("M", 2, GUEST_EMAIL), null, "w4b-nr-1");
        Order order = orderRepository.findById(response.orderId()).orElseThrow();
        order.setStatus("cancelled");
        orderRepository.saveAndFlush(order);

        when(yooKassaClient.getPayment("yk-w4b-norollback")).thenReturn(new YooKassaPaymentResponse(
                "yk-w4b-norollback", "succeeded", true,
                new YooKassaAmount("5000.00", "RUB"),
                null, "2026-12-21T12:00:00Z",
                Map.of("orderId", order.getId().toString())));

        assertThatCode(() -> paymentWebhookService.process("payment.succeeded", "yk-w4b-norollback"))
                .doesNotThrowAnyException();

        Payment payment = paymentRepository.findByProviderAndExternalPaymentId("YOOKASSA", "yk-w4b-norollback").orElseThrow();
        assertThat(payment.getStatus()).isEqualTo("succeeded");
        assertThat(paymentEventRepository.findByProviderAndExternalEventId("YOOKASSA", "yk-w4b-norollback:succeeded"))
                .isPresent();
        assertThat(orderRepository.findById(order.getId()).orElseThrow().getStatus()).isEqualTo("cancelled");
    }

    @Test
    void webhookCanceledReleasesStockOnceAndRejectsIntegrityMismatches() {
        stubYooKassaCreate("yk-w4b-cancel", "https://yookassa.ru/confirm/cancel");
        CheckoutResponse response = checkoutService.createOrder(checkoutRequest("M", 2, GUEST_EMAIL), null, "w4b-cancel-1");
        Order order = orderRepository.findById(response.orderId()).orElseThrow();
        assertThat(productRepository.findById(PRODUCT_ID).orElseThrow().getStockQuantity()).isEqualTo(8);

        // Mismatched payloads must NOT insert payment_events or mutate order state.
        when(yooKassaClient.getPayment("yk-w4b-cancel")).thenReturn(new YooKassaPaymentResponse(
                "yk-w4b-cancel", "succeeded", false,
                new YooKassaAmount("5000.00", "RUB"), null, null, Map.of("orderId", order.getId().toString())));
        paymentWebhookService.process("payment.succeeded", "yk-w4b-cancel");

        when(yooKassaClient.getPayment("yk-w4b-cancel")).thenReturn(new YooKassaPaymentResponse(
                "yk-w4b-cancel", "succeeded", true,
                new YooKassaAmount("5000.00", "USD"), null, null, Map.of("orderId", order.getId().toString())));
        paymentWebhookService.process("payment.succeeded", "yk-w4b-cancel");

        when(yooKassaClient.getPayment("yk-w4b-cancel")).thenReturn(new YooKassaPaymentResponse(
                "yk-w4b-cancel", "succeeded", true,
                new YooKassaAmount("10.00", "RUB"), null, null, Map.of("orderId", order.getId().toString())));
        paymentWebhookService.process("payment.succeeded", "yk-w4b-cancel");

        when(yooKassaClient.getPayment("yk-w4b-cancel")).thenReturn(new YooKassaPaymentResponse(
                "yk-w4b-cancel", "succeeded", true,
                new YooKassaAmount("5000.00", "RUB"), null, null, Map.of("orderId", UUID.randomUUID().toString())));
        paymentWebhookService.process("payment.succeeded", "yk-w4b-cancel");

        assertThat(paymentEventRepository.findAll()).isEmpty();
        assertThat(orderRepository.findById(order.getId()).orElseThrow().getStatus()).isEqualTo("awaiting_payment");
        assertThat(productRepository.findById(PRODUCT_ID).orElseThrow().getStockQuantity()).isEqualTo(8);

        // Valid canceled webhook releases stock exactly once; duplicate webhook is a no-op.
        when(yooKassaClient.getPayment("yk-w4b-cancel")).thenReturn(new YooKassaPaymentResponse(
                "yk-w4b-cancel", "canceled", false,
                new YooKassaAmount("5000.00", "RUB"), null, null, Map.of("orderId", order.getId().toString())));
        paymentWebhookService.process("payment.canceled", "yk-w4b-cancel");
        paymentWebhookService.process("payment.canceled", "yk-w4b-cancel");

        assertThat(paymentEventRepository.findAll()).hasSize(1);
        Order updated = orderRepository.findById(order.getId()).orElseThrow();
        assertThat(updated.getStatus()).isEqualTo("payment_failed");
        assertThat(updated.isStockReleased()).isTrue();
        assertThat(productRepository.findById(PRODUCT_ID).orElseThrow().getStockQuantity()).isEqualTo(10);
    }

    @Test
    void sizeValidationUsesProductModelSizesAndRejectsInactiveModel() {
        // Stale products.sizes has "XL", while product_models.sizes only has S, M, L.
        assertThatThrownBy(() -> checkoutService.createOrder(checkoutRequest("XL", 1, GUEST_EMAIL), null, "w4b-size-1"))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("invalid_size");

        ProductModel model = productModelRepository.findById(modelId).orElseThrow();
        model.setActive(false);
        productModelRepository.saveAndFlush(model);

        assertThatThrownBy(() -> checkoutService.createOrder(checkoutRequest("M", 1, GUEST_EMAIL), null, "w4b-size-2"))
                .isInstanceOf(NotFoundException.class)
                .hasMessage("product_not_found");
    }

    @Test
    void idempotencyKeyIsIsolatedBetweenGuestAndAuthenticatedUser() {
        stubYooKassaCreate("yk-w4b-cross", "https://yookassa.ru/confirm/cross");
        User userA = userRepository.save(new User(
                GUEST_EMAIL, "Анна", "Юзер", "hash", LocalDate.of(1995, 1, 1), false, true));
        CheckoutRequest req = checkoutRequest("M", 1, GUEST_EMAIL);

        CheckoutResponse guestOrder = checkoutService.createOrder(req, null, "w4b-cross-key");
        assertThat(guestOrder.orderId()).isNotNull();

        assertThatThrownBy(() -> checkoutService.createOrder(req, userA, "w4b-cross-key"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");
    }

    @Test
    void sweeperCancelsExpiredDraftsWithCursorQueriesAndReleasesStockOnce() {
        Instant oldTime = Instant.now().minus(30, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.MILLIS);
        Product product = productRepository.findById(PRODUCT_ID).orElseThrow();
        product.setStockQuantity(4);
        productRepository.saveAndFlush(product);

        UUID id1 = createExpiredDraftWithItem(product, 2, oldTime);
        UUID id2 = createExpiredDraftWithItem(product, 1, oldTime.plusSeconds(10));

        // Verify cursor pagination query returns id2 after (id1.createdAt, id1).
        Order persisted1 = orderRepository.findById(id1).orElseThrow();
        List<UUID> afterPage = orderRepository.findExpiredDraftIdsAfter(
                Instant.now().minus(5, ChronoUnit.MINUTES),
                persisted1.getCreatedAt(), id1,
                org.springframework.data.domain.PageRequest.of(0, 10));
        assertThat(afterPage).containsExactly(id2);

        orderExpirationSweeper.sweepExpiredDrafts(Instant.now());
        // Second pass must be an idempotent no-op.
        orderExpirationSweeper.sweepExpiredDrafts(Instant.now());

        Order d1 = orderRepository.findById(id1).orElseThrow();
        Order d2 = orderRepository.findById(id2).orElseThrow();
        assertThat(d1.getStatus()).isEqualTo("cancelled");
        assertThat(d1.isStockReleased()).isTrue();
        assertThat(d1.getIdempotencyKey()).isNull();
        assertThat(d2.getStatus()).isEqualTo("cancelled");
        assertThat(d2.isStockReleased()).isTrue();
        assertThat(d2.getIdempotencyKey()).isNull();
        assertThat(productRepository.findById(PRODUCT_ID).orElseThrow().getStockQuantity()).isEqualTo(7);
    }

    private UUID createExpiredDraftWithItem(Product product, int qty, Instant createdAt) {
        return transactionTemplate.execute(tx -> {
            Order draft = new Order(null, new BigDecimal("2500.00").multiply(BigDecimal.valueOf(qty)));
            draft.setStatus("draft");
            draft.setStockReleased(false);
            draft.setIdempotencyKey("exp-" + UUID.randomUUID());
            draft.setIdempotencyRequestHash("hash-" + UUID.randomUUID());
            draft.setCustomerEmail(GUEST_EMAIL);
            draft.getItems().add(new com.reinasleo.api.model.OrderItem(
                    draft, product, "M", qty, new BigDecimal("2500.00")));
            Order saved = orderRepository.saveAndFlush(draft);
            entityManager.createNativeQuery("UPDATE orders SET created_at = ?1 WHERE id = ?2")
                    .setParameter(1, createdAt)
                    .setParameter(2, saved.getId())
                    .executeUpdate();
            return saved.getId();
        });
    }
}
