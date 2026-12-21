package com.reinasleo.api.service;

import com.reinasleo.api.client.CreatePaymentRequest;
import com.reinasleo.api.client.YooKassaAmount;
import com.reinasleo.api.client.YooKassaApiException;
import com.reinasleo.api.client.YooKassaClient;
import com.reinasleo.api.client.YooKassaConfirmationResponse;
import com.reinasleo.api.client.YooKassaPaymentResponse;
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
import com.reinasleo.api.service.storefront.VariantPriceCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CheckoutServiceTest {

    @Mock private ProductRepository productRepository;
    @Mock private ProductModelRepository productModelRepository;
    @Mock private OrderRepository orderRepository;
    @Mock private PaymentRepository paymentRepository;
    @Mock private MarketplacePriceRepository marketplacePrices;
    @Mock private OrderStateService orderStateService;
    @Mock private OrderStockService orderStockService;
    @Mock private YooKassaClient yooKassaClient;

    private CheckoutService service;
    private Product product;
    private AtomicReference<Order> storedOrder;

    private static final YooKassaProperties ENABLED_PROPS =
            new YooKassaProperties("test-shop", "test-secret", true, "https://reinasleo.com");

    private static TransactionTemplate syncTxTemplate() {
        return new TransactionTemplate() {
            @Override
            public <T> T execute(TransactionCallback<T> action) {
                return action.doInTransaction(new SimpleTransactionStatus());
            }

            @Override
            public void executeWithoutResult(Consumer<TransactionStatus> action) {
                action.accept(new SimpleTransactionStatus());
            }
        };
    }

    @BeforeEach
    void setUp() {
        storedOrder = new AtomicReference<>();
        service = newService(ENABLED_PROPS);

        product = new Product();
        product.setId("prod-1");
        product.setTitle("Silk dress");
        product.setPrice(new BigDecimal("2500.00"));
        product.setStockQuantity(10);
        product.setActive(true);
        product.setSizes(new String[]{"S", "M"});

        lenient().when(productRepository.findByIdForUpdate("prod-1")).thenReturn(Optional.of(product));
        lenient().when(orderRepository.saveAndFlush(any(Order.class))).thenAnswer(inv -> {
            Order order = inv.getArgument(0);
            if (order.getId() == null) {
                ReflectionTestUtils.setField(order, "id", UUID.randomUUID());
            }
            storedOrder.set(order);
            return order;
        });
        lenient().when(orderRepository.save(any(Order.class))).thenAnswer(inv -> {
            Order order = inv.getArgument(0);
            if (order.getId() == null) {
                ReflectionTestUtils.setField(order, "id", UUID.randomUUID());
            }
            storedOrder.set(order);
            return order;
        });
        lenient().when(orderRepository.findByIdForUpdate(any(UUID.class))).thenAnswer(inv -> {
            UUID id = inv.getArgument(0);
            Order current = storedOrder.get();
            return (current != null && id.equals(current.getId())) ? Optional.of(current) : Optional.empty();
        });
        lenient().when(orderStateService.transition(any(Order.class), any(OrderState.class))).thenAnswer(inv -> {
            Order order = inv.getArgument(0);
            order.setStatus(((OrderState) inv.getArgument(1)).toDbValue());
            return order;
        });
        lenient().when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenReturn(paymentResponse("pending"));
    }

    private CheckoutService newService(YooKassaProperties props) {
        return new CheckoutService(productRepository, productModelRepository, orderRepository,
                paymentRepository, marketplacePrices, new VariantPriceCalculator(),
                orderStateService, orderStockService, yooKassaClient, props, syncTxTemplate());
    }

    private static YooKassaPaymentResponse paymentResponse(String status) {
        return new YooKassaPaymentResponse("yk-123", status, false,
                new YooKassaAmount("5000.00", "RUB"),
                new YooKassaConfirmationResponse("redirect", "https://yookassa.ru/confirm/yk-123"),
                null, Map.of());
    }

    private static CheckoutRequest request() {
        return request(null);
    }

    private static CheckoutRequest request(String locale) {
        return new CheckoutRequest(
                List.of(new CheckoutItemRequest("prod-1", "M", 2)),
                "buyer@example.com",
                "+79991234567",
                "Anna",
                new CheckoutAddressRequest("Москва", "Тверская", "1", "12", null),
                locale);
    }

    @Test
    void createOrder_guestHappyPath_returnsConfirmationUrlAndLeavesUserNull() {
        CheckoutResponse response = service.createOrder(request(), null);

        assertThat(response.orderId()).isNotNull();
        assertThat(response.confirmationUrl()).isEqualTo("https://yookassa.ru/confirm/yk-123");
        assertThat(storedOrder.get().getUser()).isNull();
    }

    @Test
    void createOrder_orderGoesThroughStateMachine_draftThenAwaitingPayment() {
        service.createOrder(request(), null);

        ArgumentCaptor<Order> orderCaptor = ArgumentCaptor.forClass(Order.class);
        verify(orderStateService).transition(orderCaptor.capture(), eq(OrderState.AWAITING_PAYMENT));
        Order order = orderCaptor.getValue();
        assertThat(order.getStatus()).isEqualTo("awaiting_payment");
        assertThat(order.getCustomerEmail()).isEqualTo("buyer@example.com");
        assertThat(order.getCustomerPhone()).isEqualTo("+79991234567");
        assertThat(order.getDeliveryAddress())
                .containsEntry("city", "Москва")
                .containsEntry("street", "Тверская")
                .containsEntry("house", "1")
                .containsEntry("apartment", "12")
                .doesNotContainKey("comment");
        assertThat(order.getPaymentStatus()).isEqualTo("pending");
    }

    @Test
    void createOrder_priceAnd54FzReceiptSentWithConfiguredVatAndTaxSystem() {
        service.createOrder(request("en"), null);

        ArgumentCaptor<CreatePaymentRequest> captor = ArgumentCaptor.forClass(CreatePaymentRequest.class);
        verify(yooKassaClient).createPayment(captor.capture(), any(UUID.class));
        CreatePaymentRequest sent = captor.getValue();

        assertThat(sent.amount().value()).isEqualTo("5000.00");
        assertThat(sent.amount().currency()).isEqualTo("RUB");
        assertThat(sent.capture()).isTrue();
        assertThat(sent.confirmation().type()).isEqualTo("redirect");
        assertThat(sent.confirmation().returnUrl()).startsWith("https://reinasleo.com/en/checkout/result?orderId=");
        assertThat(sent.receipt().customer().email()).isEqualTo("buyer@example.com");
        assertThat(sent.receipt().taxSystemCode()).isEqualTo(3);
        assertThat(sent.receipt().items()).hasSize(1);
        var receiptItem = sent.receipt().items().get(0);
        assertThat(receiptItem.description()).isEqualTo("Silk dress");
        assertThat(receiptItem.quantity()).isEqualTo("2.00");
        assertThat(receiptItem.amount().value()).isEqualTo("2500.00");
        assertThat(receiptItem.vatCode()).isEqualTo(7);
        assertThat(receiptItem.paymentSubject()).isEqualTo("commodity");
        assertThat(receiptItem.paymentMode()).isEqualTo("full_payment");
    }

    @Test
    void createOrder_defaultsLocaleToRuInReturnUrl() {
        service.createOrder(request(null), null);

        ArgumentCaptor<CreatePaymentRequest> captor = ArgumentCaptor.forClass(CreatePaymentRequest.class);
        verify(yooKassaClient).createPayment(captor.capture(), any(UUID.class));
        assertThat(captor.getValue().confirmation().returnUrl())
                .startsWith("https://reinasleo.com/ru/checkout/result?orderId=");
    }

    @Test
    void createOrder_persistsPaymentRowWithExternalIdAndConfirmationUrl() {
        service.createOrder(request(), null);

        ArgumentCaptor<Payment> captor = ArgumentCaptor.forClass(Payment.class);
        verify(paymentRepository).save(captor.capture());
        Payment payment = captor.getValue();
        assertThat(payment.getProvider()).isEqualTo("YOOKASSA");
        assertThat(payment.getExternalPaymentId()).isEqualTo("yk-123");
        assertThat(payment.getStatus()).isEqualTo("pending");
        assertThat(payment.getAmount()).isEqualByComparingTo("5000.00");
        assertThat(payment.getConfirmationUrl()).isEqualTo("https://yookassa.ru/confirm/yk-123");
        assertThat(payment.getMetadata()).containsKey("idempotenceKey");
    }

    @Test
    void createOrder_decrementsStock() {
        service.createOrder(request(), null);

        assertThat(product.getStockQuantity()).isEqualTo(8);
        verify(productRepository).save(product);
    }

    @Test
    void createOrder_duplicateProductLinesWithDifferentSizes_sumsTotalStockCheck() {
        product.setStockQuantity(3);
        CheckoutRequest duplicateLines = new CheckoutRequest(
                List.of(
                        new CheckoutItemRequest("prod-1", "S", 2),
                        new CheckoutItemRequest("prod-1", "M", 2)),
                "buyer@example.com", "+79991234567", "Anna",
                new CheckoutAddressRequest("Москва", "Тверская", "1", null, null));

        assertThatThrownBy(() -> service.createOrder(duplicateLines, null))
                .isInstanceOf(OutOfStockException.class);
        verifyNoInteractions(yooKassaClient);
    }

    @Test
    void createOrder_orderItemsPricedFromDb() {
        service.createOrder(request(), null);

        Order order = storedOrder.get();
        assertThat(order.getTotal()).isEqualByComparingTo("5000.00");
        assertThat(order.getItems()).hasSize(1);
        assertThat(order.getItems().get(0).getPrice()).isEqualByComparingTo("2500.00");
        assertThat(order.getItems().get(0).getQuantity()).isEqualTo(2);
    }

    @Test
    void createOrder_authenticatedUser_attachesUserToOrder() {
        User user = new User("member@example.com", "Member", null, "hash", null, false, true);
        ReflectionTestUtils.setField(user, "id", UUID.randomUUID());

        service.createOrder(request(), user);

        assertThat(storedOrder.get().getUser()).isSameAs(user);
    }

    @Test
    void createOrder_invalidIdempotencyKey_throwsBadRequest() {
        assertThatThrownBy(() -> service.createOrder(request(), null, "   "))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("invalid_idempotency_key");
        assertThatThrownBy(() -> service.createOrder(request(), null, "bad key with spaces"))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("invalid_idempotency_key");
        assertThatThrownBy(() -> service.createOrder(request(), null, "a".repeat(65)))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("invalid_idempotency_key");
        verifyNoInteractions(productRepository, orderRepository, yooKassaClient);
    }

    @Test
    void createOrder_idempotencyKeyOnDraftOrder_throwsCheckoutInProgress() {
        CheckoutResponse first = service.createOrder(request(), null, "idem-1");
        Order existing = storedOrder.get();
        existing.setStatus("draft");
        when(orderRepository.findByIdempotencyKey("idem-1")).thenReturn(Optional.of(existing));

        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-1"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("checkout_in_progress");
        assertThat(first.orderId()).isEqualTo(existing.getId());
    }

    @Test
    void createOrder_idempotencyKeyWithDifferentRequest_throwsConflict() {
        service.createOrder(request(), null, "idem-2");
        Order existing = storedOrder.get();
        when(orderRepository.findByIdempotencyKey("idem-2")).thenReturn(Optional.of(existing));

        CheckoutRequest different = new CheckoutRequest(
                List.of(new CheckoutItemRequest("prod-1", "S", 2)),
                "buyer@example.com", "+79991234567", "Anna",
                new CheckoutAddressRequest("Москва", "Тверская", "1", "12", null));

        assertThatThrownBy(() -> service.createOrder(different, null, "idem-2"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");
    }

    @Test
    void createOrder_idempotencyKeyOnCancelledOrPaymentFailedOrder_throwsConflict() {
        service.createOrder(request(), null, "idem-term");
        Order existing = storedOrder.get();
        when(orderRepository.findByIdempotencyKey("idem-term")).thenReturn(Optional.of(existing));

        existing.setStatus("cancelled");
        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-term"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");

        existing.setStatus("payment_failed");
        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-term"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");

        existing.setStatus("refunded");
        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-term"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");

        existing.setStatus("delivered");
        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-term"))
                .isInstanceOf(ConflictException.class)
                .hasMessage("idempotency_key_conflict");

        verify(paymentRepository, never()).findTopByOrderIdOrderByCreatedAtDesc(any());
    }

    @Test
    void createOrder_zeroOrNegativePrice_rejectedAsNotForSale() {
        product.setPrice(BigDecimal.ZERO);
        assertThatThrownBy(() -> service.createOrder(request(), null))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("product_not_for_sale");

        product.setPrice(new BigDecimal("-10.00"));
        assertThatThrownBy(() -> service.createOrder(request(), null))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("product_not_for_sale");

        verifyNoInteractions(yooKassaClient);
    }

    @Test
    void createOrder_nonHttpsOrOversizedConfirmationUrl_compensatesAndThrows() {
        when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenReturn(new YooKassaPaymentResponse("yk-http", "pending", false,
                        new YooKassaAmount("5000.00", "RUB"),
                        new YooKassaConfirmationResponse("redirect", "http://yookassa.ru/confirm/bad"),
                        null, Map.of()));
        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-http"))
                .isInstanceOf(YooKassaApiException.class)
                .hasMessageContaining("confirmation_url is invalid");

        String tooLong = "https://yookassa.ru/" + "a".repeat(2040);
        when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenReturn(new YooKassaPaymentResponse("yk-long", "pending", false,
                        new YooKassaAmount("5000.00", "RUB"),
                        new YooKassaConfirmationResponse("redirect", tooLong),
                        null, Map.of()));
        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-long"))
                .isInstanceOf(YooKassaApiException.class)
                .hasMessageContaining("confirmation_url is invalid");

        verify(orderStockService, org.mockito.Mockito.times(2)).releaseStockIfHeld(any(Order.class));
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void createOrder_outOfStock_throwsBeforeYooKassa() {
        CheckoutRequest req = new CheckoutRequest(
                List.of(new CheckoutItemRequest("prod-1", "M", 20)),
                "buyer@example.com", "+79991234567", "Anna",
                new CheckoutAddressRequest("Москва", "Тверская", "1", null, null));

        assertThatThrownBy(() -> service.createOrder(req, null))
                .isInstanceOf(OutOfStockException.class);

        verifyNoInteractions(yooKassaClient);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void createOrder_unknownSize_throwsBadRequest() {
        CheckoutRequest req = new CheckoutRequest(
                List.of(new CheckoutItemRequest("prod-1", "XXL", 1)),
                "buyer@example.com", "+79991234567", "Anna",
                new CheckoutAddressRequest("Москва", "Тверская", "1", null, null));

        assertThatThrownBy(() -> service.createOrder(req, null))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("invalid_size");
        verifyNoInteractions(yooKassaClient);
    }

    @Test
    void createOrder_usesProductModelSizesAndRejectsInactiveModel() {
        UUID modelId = UUID.randomUUID();
        product.setModelId(modelId);
        product.setSizes(new String[]{"S", "M"});
        ProductModel model = new ProductModel();
        ReflectionTestUtils.setField(model, "id", modelId);
        model.setSizes(new String[]{"XS", "L"});
        model.setActive(true);
        when(productModelRepository.findAllById(any())).thenReturn(List.of(model));

        assertThatThrownBy(() -> service.createOrder(request(), null))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("invalid_size");

        model.setActive(false);
        assertThatThrownBy(() -> service.createOrder(request(), null))
                .isInstanceOf(NotFoundException.class)
                .hasMessage("product_not_found");
    }

    @Test
    void createOrder_productWithoutPrice_isRejectedAsNotForSale() {
        Product preorder = new Product();
        preorder.setId("wb-1287075011");
        preorder.setTitle("Спортивный костюм с кантом — Чёрный");
        preorder.setPrice(null);
        preorder.setStockQuantity(5);
        preorder.setActive(true);
        preorder.setSizes(new String[]{"S", "M"});
        when(productRepository.findByIdForUpdate("wb-1287075011")).thenReturn(Optional.of(preorder));

        CheckoutRequest req = new CheckoutRequest(
                List.of(new CheckoutItemRequest("wb-1287075011", "M", 1)),
                "buyer@example.com", "+79991234567", "Anna",
                new CheckoutAddressRequest("Москва", "Тверская", "1", null, null));

        assertThatThrownBy(() -> service.createOrder(req, null))
                .isInstanceOf(BadRequestException.class)
                .hasMessage("product_not_for_sale");
        verifyNoInteractions(yooKassaClient);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void createOrder_inactiveProduct_throwsNotFound() {
        product.setActive(false);

        assertThatThrownBy(() -> service.createOrder(request(), null))
                .isInstanceOf(NotFoundException.class)
                .hasMessage("product_not_found");
        verifyNoInteractions(yooKassaClient);
    }

    @Test
    void createOrder_checkoutDisabled_throws503Exception() {
        CheckoutService disabled = newService(
                new YooKassaProperties("test-shop", "test-secret", false, "https://reinasleo.com"));

        assertThatThrownBy(() -> disabled.createOrder(request(), null))
                .isInstanceOf(CheckoutDisabledException.class);

        verifyNoInteractions(productRepository, productModelRepository, orderRepository, paymentRepository,
                orderStateService, orderStockService, yooKassaClient);
    }

    @Test
    void createOrder_yooKassaFailure_compensatesDraftAndPropagates() {
        when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenThrow(new YooKassaApiException("YooKassa createPayment failed with status 500", 500));

        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-fail"))
                .isInstanceOf(YooKassaApiException.class);

        Order order = storedOrder.get();
        verify(orderStockService).releaseStockIfHeld(order);
        assertThat(order.getIdempotencyKey()).isNull();
        assertThat(order.getIdempotencyRequestHash()).isNull();
        assertThat(order.getStatus()).isEqualTo("cancelled");
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void createOrder_yooKassaResponseWithoutConfirmationUrl_compensatesAndThrows() {
        when(yooKassaClient.createPayment(any(CreatePaymentRequest.class), any(UUID.class)))
                .thenReturn(new YooKassaPaymentResponse("yk-123", "pending", false,
                        new YooKassaAmount("5000.00", "RUB"), null, null, Map.of()));

        assertThatThrownBy(() -> service.createOrder(request(), null, "idem-no-url"))
                .isInstanceOf(YooKassaApiException.class);

        Order order = storedOrder.get();
        verify(orderStockService).releaseStockIfHeld(order);
        assertThat(order.getIdempotencyKey()).isNull();
        assertThat(order.getIdempotencyRequestHash()).isNull();
        assertThat(order.getStatus()).isEqualTo("cancelled");
        verify(paymentRepository, never()).save(any());
    }
}
