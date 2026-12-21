package com.reinasleo.api.service;

import com.reinasleo.api.client.YooKassaAmount;
import com.reinasleo.api.client.YooKassaApiException;
import com.reinasleo.api.client.YooKassaClient;
import com.reinasleo.api.client.YooKassaPaymentResponse;
import com.reinasleo.api.config.YooKassaProperties;
import com.reinasleo.api.model.Order;
import com.reinasleo.api.model.OrderState;
import com.reinasleo.api.model.Payment;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.PaymentRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OrderExpirationSweeperTest {

    @Mock private OrderRepository orderRepository;
    @Mock private PaymentRepository paymentRepository;
    @Mock private OrderStateService orderStateService;
    @Mock private OrderStockService orderStockService;
    @Mock private PaymentWebhookService paymentWebhookService;
    @Mock private YooKassaClient yooKassaClient;

    private TransactionTemplate txTemplate;
    private OrderExpirationSweeper sweeper;
    private YooKassaProperties enabledProps;

    @BeforeEach
    void setUp() {
        txTemplate = new TransactionTemplate() {
            @Override
            public <T> T execute(TransactionCallback<T> action) {
                return action.doInTransaction(new SimpleTransactionStatus());
            }

            @Override
            public void executeWithoutResult(Consumer<TransactionStatus> action) {
                action.accept(new SimpleTransactionStatus());
            }
        };
        enabledProps = new YooKassaProperties("shop", "secret", true, "https://reinasleo.com", 7, 3, 5, 65, 24);
        sweeper = new OrderExpirationSweeper(orderRepository, paymentRepository, orderStateService,
                orderStockService, paymentWebhookService, yooKassaClient, enabledProps, txTemplate);

        lenient().when(orderStateService.transition(any(Order.class), any(OrderState.class))).thenAnswer(inv -> {
            Order order = inv.getArgument(0);
            order.setStatus(((OrderState) inv.getArgument(1)).toDbValue());
            return order;
        });
    }

    private Order order(String status, Instant createdAt) {
        Order order = new Order(null, new BigDecimal("5000.00"));
        UUID id = UUID.randomUUID();
        ReflectionTestUtils.setField(order, "id", id);
        ReflectionTestUtils.setField(order, "createdAt", createdAt);
        order.setStatus(status);
        return order;
    }

    private Payment payment(Order order, String externalId, String status) {
        return new Payment(order, "YOOKASSA", externalId, new BigDecimal("5000.00"), status);
    }

    @Test
    void sweep_whenDisabled_isNoOp() {
        OrderExpirationSweeper disabled = new OrderExpirationSweeper(
                orderRepository, paymentRepository, orderStateService, orderStockService,
                paymentWebhookService, yooKassaClient,
                new YooKassaProperties("", "", false, "https://reinasleo.com"), txTemplate);

        disabled.sweep();

        verifyNoInteractions(orderRepository, paymentRepository, orderStateService,
                orderStockService, paymentWebhookService, yooKassaClient);
    }

    @Test
    void sweepExpiredDrafts_cancelsReleasesStockAndClearsIdempotencyFields() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order draft = order("draft", now.minus(10, ChronoUnit.MINUTES));
        draft.setIdempotencyKey("idem-old");
        draft.setIdempotencyRequestHash("hash-old");
        when(orderRepository.findExpiredDraftIds(eq(now.minus(5, ChronoUnit.MINUTES)), any(Pageable.class)))
                .thenReturn(List.of(draft.getId()));
        when(orderRepository.findByIdForUpdate(draft.getId())).thenReturn(Optional.of(draft));

        sweeper.sweepExpiredDrafts(now);

        verify(orderStockService).releaseStockIfHeld(draft);
        verify(orderStateService).transition(draft, OrderState.CANCELLED);
        assertThat(draft.getIdempotencyKey()).isNull();
        assertThat(draft.getIdempotencyRequestHash()).isNull();
        verify(orderRepository).save(draft);
    }

    @Test
    void sweepExpiredAwaitingPayments_succeededDelegatesToWebhookService() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(70, ChronoUnit.MINUTES));
        Payment payment = payment(order, "yk-succ", "pending");
        YooKassaPaymentResponse verified = new YooKassaPaymentResponse(
                "yk-succ", "succeeded", true, new YooKassaAmount("5000.00", "RUB"),
                null, now.toString(), Map.of("orderId", order.getId().toString()));
        when(orderRepository.findExpiredAwaitingPaymentIds(eq(now.minus(65, ChronoUnit.MINUTES)), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(yooKassaClient.getPayment("yk-succ")).thenReturn(verified);

        sweeper.sweepExpiredAwaitingPayments(now);

        verify(paymentWebhookService).applyVerifiedPayment("sweeper.reconcile", "yk-succ", verified);
        verifyNoInteractions(orderStockService, orderStateService);
    }

    @Test
    void sweepExpiredAwaitingPayments_canceledDelegatesToWebhookService() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(70, ChronoUnit.MINUTES));
        Payment payment = payment(order, "yk-canc", "pending");
        YooKassaPaymentResponse verified = new YooKassaPaymentResponse(
                "yk-canc", "canceled", false, new YooKassaAmount("5000.00", "RUB"),
                null, null, Map.of("orderId", order.getId().toString()));
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(yooKassaClient.getPayment("yk-canc")).thenReturn(verified);

        sweeper.sweepExpiredAwaitingPayments(now);

        verify(paymentWebhookService).applyVerifiedPayment("sweeper.reconcile", "yk-canc", verified);
        verifyNoInteractions(orderStockService, orderStateService);
    }

    @Test
    void sweepExpiredAwaitingPayments_provider404CancelsAndReleasesStock() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(70, ChronoUnit.MINUTES));
        Payment payment = payment(order, "yk-404", "pending");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(orderRepository.findByIdForUpdate(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(paymentRepository.findByOrderIdOrderByCreatedAtDescForUpdate(eq(order.getId()), any(Pageable.class)))
                .thenReturn(List.of(payment));
        when(yooKassaClient.getPayment("yk-404")).thenThrow(new YooKassaApiException("not found", 404));

        sweeper.sweepExpiredAwaitingPayments(now);

        assertThat(payment.getStatus()).isEqualTo("canceled");
        assertThat(order.getPaymentStatus()).isEqualTo("canceled");
        verify(paymentRepository).save(payment);
        verify(orderStockService).releaseStockIfHeld(order);
        verify(orderStateService).transition(order, OrderState.CANCELLED);
    }

    @Test
    void sweepExpiredAwaitingPayments_provider500Skips() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(70, ChronoUnit.MINUTES));
        Payment payment = payment(order, "yk-500", "pending");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(yooKassaClient.getPayment("yk-500")).thenThrow(new YooKassaApiException("boom", 500));

        sweeper.sweepExpiredAwaitingPayments(now);

        verifyNoInteractions(paymentWebhookService, orderStockService, orderStateService);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void sweepExpiredAwaitingPayments_pendingUnder24hSkips() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(12, ChronoUnit.HOURS));
        Payment payment = payment(order, "yk-pend-short", "pending");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(yooKassaClient.getPayment("yk-pend-short")).thenReturn(new YooKassaPaymentResponse(
                "yk-pend-short", "pending", false, new YooKassaAmount("5000.00", "RUB"),
                null, null, Map.of()));

        sweeper.sweepExpiredAwaitingPayments(now);

        verifyNoInteractions(paymentWebhookService, orderStockService, orderStateService);
    }

    @Test
    void sweepExpiredAwaitingPayments_pendingOver24hCancelsAndReleasesStock() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(25, ChronoUnit.HOURS));
        Payment payment = payment(order, "yk-pend-long", "pending");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(orderRepository.findByIdForUpdate(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(paymentRepository.findByOrderIdOrderByCreatedAtDescForUpdate(eq(order.getId()), any(Pageable.class)))
                .thenReturn(List.of(payment));
        when(yooKassaClient.getPayment("yk-pend-long")).thenReturn(new YooKassaPaymentResponse(
                "yk-pend-long", "pending", false, new YooKassaAmount("5000.00", "RUB"),
                null, null, Map.of()));

        sweeper.sweepExpiredAwaitingPayments(now);

        assertThat(payment.getStatus()).isEqualTo("canceled");
        assertThat(order.getPaymentStatus()).isEqualTo("canceled");
        verify(orderStockService).releaseStockIfHeld(order);
        verify(orderStateService).transition(order, OrderState.CANCELLED);
    }

    @Test
    void sweepExpiredAwaitingPayments_noPaymentOver24hCancelsAndReleasesStock() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("pending", now.minus(25, ChronoUnit.HOURS));
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(orderRepository.findByIdForUpdate(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.empty());

        sweeper.sweepExpiredAwaitingPayments(now);

        verifyNoInteractions(yooKassaClient, paymentWebhookService);
        verify(orderStockService).releaseStockIfHeld(order);
        verify(orderStateService).transition(order, OrderState.CANCELLED);
    }

    @Test
    void sweepExpiredAwaitingPayments_waitingForCaptureOver24h_backsOffWithoutCancellingOrReleasingStock() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(30, ChronoUnit.HOURS));
        Payment payment = payment(order, "yk-wfc", "waiting_for_capture");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(yooKassaClient.getPayment("yk-wfc")).thenReturn(new YooKassaPaymentResponse(
                "yk-wfc", "waiting_for_capture", false, new YooKassaAmount("5000.00", "RUB"),
                null, null, Map.of()));

        sweeper.sweepExpiredAwaitingPayments(now);
        // Immediate next tick must not re-poll due to 60m backoff.
        sweeper.sweepExpiredAwaitingPayments(now.plus(5, ChronoUnit.MINUTES));

        verify(yooKassaClient, org.mockito.Mockito.times(1)).getPayment("yk-wfc");
        verifyNoInteractions(paymentWebhookService, orderStockService, orderStateService);
        assertThat(order.getStatus()).isEqualTo("awaiting_payment");
    }

    @Test
    void sweepExpiredAwaitingPayments_cancelAndReleaseAbortsOnMismatchMissingOrSucceededPayment() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");

        // Mismatched externalPaymentId
        Order mismatchOrder = order("awaiting_payment", now.minus(25, ChronoUnit.HOURS));
        Payment oldPayment = payment(mismatchOrder, "yk-old", "pending");
        Payment newPayment = payment(mismatchOrder, "yk-new", "pending");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(mismatchOrder.getId()));
        when(orderRepository.findById(mismatchOrder.getId())).thenReturn(Optional.of(mismatchOrder));
        when(orderRepository.findByIdForUpdate(mismatchOrder.getId())).thenReturn(Optional.of(mismatchOrder));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(mismatchOrder.getId()))
                .thenReturn(Optional.of(oldPayment));
        when(paymentRepository.findByOrderIdOrderByCreatedAtDescForUpdate(eq(mismatchOrder.getId()), any(Pageable.class)))
                .thenReturn(List.of(newPayment));
        when(yooKassaClient.getPayment("yk-old")).thenThrow(new YooKassaApiException("404", 404));
        sweeper.sweepExpiredAwaitingPayments(now);
        assertThat(mismatchOrder.getPaymentStatus()).isNull();

        // Missing payment row on cancel
        Order missingOrder = order("awaiting_payment", now.minus(25, ChronoUnit.HOURS));
        Payment vanished = payment(missingOrder, "yk-gone", "pending");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(missingOrder.getId()));
        when(orderRepository.findById(missingOrder.getId())).thenReturn(Optional.of(missingOrder));
        when(orderRepository.findByIdForUpdate(missingOrder.getId())).thenReturn(Optional.of(missingOrder));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(missingOrder.getId()))
                .thenReturn(Optional.of(vanished));
        when(paymentRepository.findByOrderIdOrderByCreatedAtDescForUpdate(eq(missingOrder.getId()), any(Pageable.class)))
                .thenReturn(List.of());
        when(yooKassaClient.getPayment("yk-gone")).thenThrow(new YooKassaApiException("404", 404));
        sweeper.sweepExpiredAwaitingPayments(now);
        assertThat(missingOrder.getPaymentStatus()).isNull();

        // Already succeeded payment on cancel
        Order paidOrder = order("awaiting_payment", now.minus(25, ChronoUnit.HOURS));
        Payment paidPayment = payment(paidOrder, "yk-paid-race", "succeeded");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(paidOrder.getId()));
        when(orderRepository.findById(paidOrder.getId())).thenReturn(Optional.of(paidOrder));
        when(orderRepository.findByIdForUpdate(paidOrder.getId())).thenReturn(Optional.of(paidOrder));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(paidOrder.getId()))
                .thenReturn(Optional.of(paidPayment));
        when(paymentRepository.findByOrderIdOrderByCreatedAtDescForUpdate(eq(paidOrder.getId()), any(Pageable.class)))
                .thenReturn(List.of(paidPayment));
        when(yooKassaClient.getPayment("yk-paid-race")).thenThrow(new YooKassaApiException("404", 404));
        sweeper.sweepExpiredAwaitingPayments(now);
        assertThat(paidOrder.getPaymentStatus()).isNull();
        assertThat(paidPayment.getStatus()).isEqualTo("succeeded");

        // waiting_for_capture raced onto locked payment before cancelAndRelease
        Order wfcOrder = order("awaiting_payment", now.minus(25, ChronoUnit.HOURS));
        Payment wfcPayment = payment(wfcOrder, "yk-wfc-race", "waiting_for_capture");
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(wfcOrder.getId()));
        when(orderRepository.findById(wfcOrder.getId())).thenReturn(Optional.of(wfcOrder));
        when(orderRepository.findByIdForUpdate(wfcOrder.getId())).thenReturn(Optional.of(wfcOrder));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(wfcOrder.getId()))
                .thenReturn(Optional.of(wfcPayment));
        when(paymentRepository.findByOrderIdOrderByCreatedAtDescForUpdate(eq(wfcOrder.getId()), any(Pageable.class)))
                .thenReturn(List.of(wfcPayment));
        when(yooKassaClient.getPayment("yk-wfc-race")).thenThrow(new YooKassaApiException("404", 404));
        sweeper.sweepExpiredAwaitingPayments(now);
        assertThat(wfcOrder.getPaymentStatus()).isNull();
        assertThat(wfcPayment.getStatus()).isEqualTo("waiting_for_capture");

        verifyNoInteractions(orderStockService, orderStateService);
    }

    @Test
    void sweepExpiredAwaitingPayments_retryOrderUsesLatestPaymentCreatedAt() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order oldOrder = order("awaiting_payment", now.minus(30, ChronoUnit.HOURS));
        Payment recentRetry = payment(oldOrder, "yk-retry", "pending");
        ReflectionTestUtils.setField(recentRetry, "createdAt", now.minus(10, ChronoUnit.MINUTES));
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(oldOrder.getId()));
        when(orderRepository.findById(oldOrder.getId())).thenReturn(Optional.of(oldOrder));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(oldOrder.getId()))
                .thenReturn(Optional.of(recentRetry));

        sweeper.sweepExpiredAwaitingPayments(now);

        verifyNoInteractions(yooKassaClient, orderStockService, orderStateService);
    }

    @Test
    void sweepExpiredAwaitingPayments_integrityMismatchBacksOffAndDoesNotRepoll() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Order order = order("awaiting_payment", now.minus(70, ChronoUnit.MINUTES));
        Payment payment = payment(order, "yk-mismatch", "pending");
        YooKassaPaymentResponse bad = new YooKassaPaymentResponse(
                "yk-mismatch", "succeeded", true, new YooKassaAmount("1.00", "RUB"),
                null, null, Map.of("orderId", order.getId().toString()));
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(List.of(order.getId()));
        when(orderRepository.findById(order.getId())).thenReturn(Optional.of(order));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order.getId())).thenReturn(Optional.of(payment));
        when(yooKassaClient.getPayment("yk-mismatch")).thenReturn(bad);
        when(paymentWebhookService.applyVerifiedPayment("sweeper.reconcile", "yk-mismatch", bad))
                .thenReturn(PaymentWebhookService.Outcome.INTEGRITY_MISMATCH);

        sweeper.sweepExpiredAwaitingPayments(now);
        sweeper.sweepExpiredAwaitingPayments(now.plus(30, ChronoUnit.MINUTES));

        verify(yooKassaClient, org.mockito.Mockito.times(1)).getPayment("yk-mismatch");
    }

    @Test
    void sweepExpiredAwaitingPayments_cursorPaginationPreventsStarvationPastFirst50Rows() {
        Instant now = Instant.parse("2026-12-21T12:00:00Z");
        Instant baseTime = now.minus(10, ChronoUnit.HOURS);
        List<Order> page1Orders = new java.util.ArrayList<>();
        for (int i = 0; i < 50; i++) {
            Order o = order("awaiting_payment", baseTime.plusSeconds(i));
            page1Orders.add(o);
            Payment p = payment(o, "yk-p1-" + i, "pending");
            when(orderRepository.findById(o.getId())).thenReturn(Optional.of(o));
            when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(o.getId())).thenReturn(Optional.of(p));
            when(yooKassaClient.getPayment("yk-p1-" + i)).thenReturn(new YooKassaPaymentResponse(
                    "yk-p1-" + i, "pending", false, new YooKassaAmount("5000.00", "RUB"),
                    null, null, Map.of()));
        }
        Order order51 = order("awaiting_payment", baseTime.plusSeconds(50));
        Payment payment51 = payment(order51, "yk-51", "pending");
        YooKassaPaymentResponse verified51 = new YooKassaPaymentResponse(
                "yk-51", "succeeded", true, new YooKassaAmount("5000.00", "RUB"),
                null, now.toString(), Map.of("orderId", order51.getId().toString()));
        when(orderRepository.findById(order51.getId())).thenReturn(Optional.of(order51));
        when(paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(order51.getId())).thenReturn(Optional.of(payment51));
        when(yooKassaClient.getPayment("yk-51")).thenReturn(verified51);

        Order lastPage1 = page1Orders.get(49);
        when(orderRepository.findExpiredAwaitingPaymentIds(any(), any(Pageable.class)))
                .thenReturn(page1Orders.stream().map(Order::getId).toList());
        when(orderRepository.findExpiredAwaitingPaymentIdsAfter(
                any(), eq(lastPage1.getCreatedAt()), eq(lastPage1.getId()), any(Pageable.class)))
                .thenReturn(List.of(order51.getId()));

        sweeper.sweepExpiredAwaitingPayments(now);

        verify(paymentWebhookService).applyVerifiedPayment("sweeper.reconcile", "yk-51", verified51);

        // Next tick backs off the 50 pending orders so YooKassa is not re-polled.
        sweeper.sweepExpiredAwaitingPayments(now.plus(1, ChronoUnit.MINUTES));
        verify(yooKassaClient, org.mockito.Mockito.times(1)).getPayment("yk-p1-0");
    }
}
