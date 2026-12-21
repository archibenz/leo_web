package com.reinasleo.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.reinasleo.api.client.YooKassaAmount;
import com.reinasleo.api.client.YooKassaApiException;
import com.reinasleo.api.client.YooKassaClient;
import com.reinasleo.api.client.YooKassaPaymentResponse;
import com.reinasleo.api.config.YooKassaProperties;
import com.reinasleo.api.exception.IllegalStateTransitionException;
import com.reinasleo.api.model.Order;
import com.reinasleo.api.model.OrderState;
import com.reinasleo.api.model.Payment;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.PaymentEventRepository;
import com.reinasleo.api.repository.PaymentRepository;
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
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PaymentWebhookServiceTest {

    private static final String PAYMENT_ID = "yk-1";

    @Mock private YooKassaClient yooKassaClient;
    @Mock private PaymentRepository paymentRepository;
    @Mock private PaymentEventRepository paymentEventRepository;
    @Mock private OrderRepository orderRepository;
    @Mock private OrderStateService orderStateService;
    @Mock private OrderStockService orderStockService;

    private TransactionTemplate txTemplate;
    private ObjectMapper objectMapper;
    private PaymentWebhookService service;
    private UUID orderId;
    private UUID paymentRowId;
    private Order order;
    private Payment payment;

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
        objectMapper = new ObjectMapper();
        YooKassaProperties enabledProps = new YooKassaProperties("shop", "secret", true, "https://reinasleo.com");
        service = new PaymentWebhookService(yooKassaClient, paymentRepository,
                paymentEventRepository, orderRepository, orderStateService, orderStockService,
                enabledProps, txTemplate, objectMapper);

        orderId = UUID.randomUUID();
        paymentRowId = UUID.randomUUID();
        User user = new User("buyer@example.com", "Anna", null, "hash", null, false, true);
        order = new Order(user, new BigDecimal("5000.00"));
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setStatus("awaiting_payment");
        payment = new Payment(order, "YOOKASSA", PAYMENT_ID, new BigDecimal("5000.00"), "pending");
        ReflectionTestUtils.setField(payment, "id", paymentRowId);

        lenient().when(paymentRepository.findByProviderAndExternalPaymentId("YOOKASSA", PAYMENT_ID))
                .thenReturn(Optional.of(payment));
        lenient().when(paymentRepository.findOrderIdByProviderAndExternalPaymentId("YOOKASSA", PAYMENT_ID))
                .thenReturn(Optional.of(orderId));
        lenient().when(paymentRepository.findByProviderAndExternalPaymentIdForUpdate("YOOKASSA", PAYMENT_ID))
                .thenReturn(Optional.of(payment));
        lenient().when(orderRepository.findByIdForUpdate(orderId)).thenReturn(Optional.of(order));
        lenient().when(paymentEventRepository.insertIfAbsent(
                        any(UUID.class), any(), any(), any(), any(), any(), any(Instant.class)))
                .thenReturn(1);
    }

    private YooKassaPaymentResponse verified(String status, String capturedAt) {
        return new YooKassaPaymentResponse(PAYMENT_ID, status, "succeeded".equals(status),
                new YooKassaAmount("5000.00", "RUB"), null, capturedAt,
                Map.of("orderId", orderId.toString()));
    }

    @Test
    void process_whenCheckoutDisabled_skipsEverything() {
        PaymentWebhookService disabledService = new PaymentWebhookService(
                yooKassaClient, paymentRepository, paymentEventRepository, orderRepository,
                orderStateService, orderStockService,
                new YooKassaProperties("", "", false, "https://reinasleo.com"), txTemplate, objectMapper);

        disabledService.process("payment.succeeded", PAYMENT_ID);

        verifyNoInteractions(yooKassaClient, paymentRepository, paymentEventRepository,
                orderStateService, orderStockService);
    }

    @Test
    void process_verifiedSucceeded_marksPaymentAndTransitionsToPaid() {
        when(yooKassaClient.getPayment(PAYMENT_ID))
                .thenReturn(verified("succeeded", "2026-07-22T10:15:30Z"));

        service.process("payment.succeeded", PAYMENT_ID);

        assertThat(payment.getStatus()).isEqualTo("succeeded");
        assertThat(payment.getCapturedAt()).isEqualTo(Instant.parse("2026-07-22T10:15:30Z"));
        assertThat(order.getPaymentStatus()).isEqualTo("succeeded");
        verify(orderStateService).transition(order, OrderState.PAID);
        verify(paymentRepository).save(payment);
        verifyNoInteractions(orderStockService);
    }

    @Test
    void process_succeeded_recordsSanitizedPaymentEventAtomically() throws Exception {
        when(yooKassaClient.getPayment(PAYMENT_ID))
                .thenReturn(verified("succeeded", "2026-07-22T10:15:30Z"));

        service.process("payment.succeeded", PAYMENT_ID);

        ArgumentCaptor<String> jsonCaptor = ArgumentCaptor.forClass(String.class);
        verify(paymentEventRepository).insertIfAbsent(
                any(UUID.class),
                eq("YOOKASSA"),
                eq("yk-1:succeeded"),
                eq("payment.succeeded"),
                eq(paymentRowId),
                jsonCaptor.capture(),
                any(Instant.class));
        @SuppressWarnings("unchecked")
        Map<String, Object> payload = objectMapper.readValue(jsonCaptor.getValue(), Map.class);
        assertThat(payload)
                .containsEntry("event", "payment.succeeded")
                .containsEntry("objectId", PAYMENT_ID)
                .containsEntry("verifiedStatus", "succeeded")
                .containsEntry("paid", true)
                .containsEntry("amount", "5000.00")
                .containsEntry("currency", "RUB")
                .containsEntry("orderId", orderId.toString());
        assertThat(jsonCaptor.getValue()).doesNotContain("buyer@example.com", "Anna");
    }

    @Test
    void process_verifiedCanceled_transitionsToPaymentFailedAndReleasesStock() {
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(verified("canceled", null));
        when(orderStateService.transition(order, OrderState.PAYMENT_FAILED)).thenAnswer(inv -> {
            order.setStatus("payment_failed");
            return order;
        });

        service.process("payment.canceled", PAYMENT_ID);

        assertThat(payment.getStatus()).isEqualTo("canceled");
        assertThat(order.getPaymentStatus()).isEqualTo("canceled");
        verify(orderStateService).transition(order, OrderState.PAYMENT_FAILED);
        verify(orderStockService).releaseStockIfHeld(order);
    }

    @Test
    void process_canceledAfterSucceeded_doesNotDowngradeOrReleaseStock() {
        payment.setStatus("succeeded");

        PaymentWebhookService.Outcome outcome =
                service.applyVerifiedPayment("payment.canceled", PAYMENT_ID, verified("canceled", null));

        assertThat(outcome).isEqualTo(PaymentWebhookService.Outcome.APPLIED);
        assertThat(payment.getStatus()).isEqualTo("succeeded");
        verifyNoInteractions(yooKassaClient, orderStateService, orderStockService);
    }

    @Test
    void process_duplicateEvent_skipsProcessingAndStockRelease() {
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(verified("canceled", null));
        when(paymentEventRepository.insertIfAbsent(
                any(UUID.class), eq("YOOKASSA"), eq("yk-1:canceled"),
                eq("payment.canceled"), eq(paymentRowId), any(), any(Instant.class)))
                .thenReturn(0);

        service.process("payment.canceled", PAYMENT_ID);

        assertThat(payment.getStatus()).isEqualTo("pending");
        verify(paymentRepository, never()).save(any());
        verifyNoInteractions(orderStateService, orderStockService);
    }

    @Test
    void process_terminalLocalPayment_shortCircuitsWithoutProviderCall() {
        for (String terminalStatus : new String[]{"succeeded", "refunded"}) {
            payment.setStatus(terminalStatus);
            service.process("payment.succeeded", PAYMENT_ID);
        }
        payment.setStatus("canceled");
        service.process("payment.canceled", PAYMENT_ID);

        verifyNoInteractions(yooKassaClient, paymentEventRepository, orderStateService, orderStockService);
    }

    @Test
    void process_canceledLocalPaymentReceivingSucceeded_stillVerifiesAndRecordsEvent() {
        payment.setStatus("canceled");
        order.setStatus("cancelled");
        when(yooKassaClient.getPayment(PAYMENT_ID))
                .thenReturn(verified("succeeded", "2026-12-21T12:00:00Z"));
        when(orderStateService.transition(order, OrderState.PAID))
                .thenThrow(new IllegalStateTransitionException("CANCELLED", "PAID"));

        service.process("payment.succeeded", PAYMENT_ID);

        verify(yooKassaClient).getPayment(PAYMENT_ID);
        verify(paymentEventRepository).insertIfAbsent(
                any(UUID.class), eq("YOOKASSA"), eq("yk-1:succeeded"),
                eq("payment.succeeded"), eq(paymentRowId), any(), any(Instant.class));
        assertThat(payment.getStatus()).isEqualTo("succeeded");
        verify(paymentRepository).save(payment);
    }

    @Test
    void applyVerifiedPayment_secondaryCanceledOrPendingOnPaidOrder_doesNotOverwriteOrderPaymentStatus() {
        order.setStatus("paid");
        order.setPaymentStatus("succeeded");
        when(orderStateService.transition(order, OrderState.PAYMENT_FAILED))
                .thenThrow(new IllegalStateTransitionException("PAID", "PAYMENT_FAILED"));

        PaymentWebhookService.Outcome canceledOutcome =
                service.applyVerifiedPayment("payment.canceled", PAYMENT_ID, verified("canceled", null));
        assertThat(canceledOutcome).isEqualTo(PaymentWebhookService.Outcome.APPLIED);
        assertThat(payment.getStatus()).isEqualTo("canceled");
        assertThat(order.getPaymentStatus()).isEqualTo("succeeded");
        verifyNoInteractions(orderStockService);

        Payment secondaryPending = new Payment(order, "YOOKASSA", "yk-2", new BigDecimal("5000.00"), "pending");
        ReflectionTestUtils.setField(secondaryPending, "id", UUID.randomUUID());
        when(paymentRepository.findOrderIdByProviderAndExternalPaymentId("YOOKASSA", "yk-2"))
                .thenReturn(Optional.of(orderId));
        when(paymentRepository.findByProviderAndExternalPaymentIdForUpdate("YOOKASSA", "yk-2"))
                .thenReturn(Optional.of(secondaryPending));
        YooKassaPaymentResponse waiting = new YooKassaPaymentResponse("yk-2", "waiting_for_capture", false,
                new YooKassaAmount("5000.00", "RUB"), null, null, Map.of("orderId", orderId.toString()));

        PaymentWebhookService.Outcome pendingOutcome =
                service.applyVerifiedPayment("payment.waiting_for_capture", "yk-2", waiting);
        assertThat(pendingOutcome).isEqualTo(PaymentWebhookService.Outcome.APPLIED);
        assertThat(secondaryPending.getStatus()).isEqualTo("waiting_for_capture");
        assertThat(order.getPaymentStatus()).isEqualTo("succeeded");
    }

    @Test
    void process_integrityMismatch_skipsEventInsertAndStateMutation() {
        // paid=false on succeeded
        YooKassaPaymentResponse badPaid = new YooKassaPaymentResponse(
                PAYMENT_ID, "succeeded", false, new YooKassaAmount("5000.00", "RUB"),
                null, null, Map.of("orderId", orderId.toString()));
        assertThat(service.applyVerifiedPayment("payment.succeeded", PAYMENT_ID, badPaid))
                .isEqualTo(PaymentWebhookService.Outcome.INTEGRITY_MISMATCH);

        // wrong currency
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(new YooKassaPaymentResponse(
                PAYMENT_ID, "succeeded", true, new YooKassaAmount("5000.00", "USD"),
                null, null, Map.of("orderId", orderId.toString())));
        service.process("payment.succeeded", PAYMENT_ID);

        // wrong amount
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(new YooKassaPaymentResponse(
                PAYMENT_ID, "succeeded", true, new YooKassaAmount("1.00", "RUB"),
                null, null, Map.of("orderId", orderId.toString())));
        service.process("payment.succeeded", PAYMENT_ID);

        // wrong metadata.orderId
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(new YooKassaPaymentResponse(
                PAYMENT_ID, "succeeded", true, new YooKassaAmount("5000.00", "RUB"),
                null, null, Map.of("orderId", UUID.randomUUID().toString())));
        service.process("payment.succeeded", PAYMENT_ID);

        // wrong verified payment id
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(new YooKassaPaymentResponse(
                "yk-other", "succeeded", true, new YooKassaAmount("5000.00", "RUB"),
                null, null, Map.of("orderId", orderId.toString())));
        service.process("payment.succeeded", PAYMENT_ID);

        verifyNoInteractions(paymentEventRepository, orderStateService, orderStockService);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void process_spoofedSucceededBody_usesVerifiedStatusInstead() {
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(verified("pending", null));

        service.process("payment.succeeded", PAYMENT_ID);

        assertThat(payment.getStatus()).isEqualTo("pending");
        assertThat(payment.getCapturedAt()).isNull();
        verifyNoInteractions(orderStateService);
        verify(paymentEventRepository).insertIfAbsent(
                any(UUID.class), eq("YOOKASSA"), eq("yk-1:pending"),
                eq("payment.pending"), eq(paymentRowId), any(), any(Instant.class));
    }

    @Test
    void process_paymentUnknownToProvider_acksQuietly() {
        when(paymentRepository.findByProviderAndExternalPaymentId("YOOKASSA", "yk-spoofed"))
                .thenReturn(Optional.of(payment));
        when(yooKassaClient.getPayment("yk-spoofed"))
                .thenThrow(new YooKassaApiException("YooKassa getPayment failed with status 404", 404));

        assertThatCode(() -> service.process("payment.succeeded", "yk-spoofed"))
                .doesNotThrowAnyException();

        verifyNoInteractions(paymentEventRepository, orderStateService);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void process_noLocalPaymentRow_skipsProviderCallAndAcksWithoutStateChange() {
        when(paymentRepository.findByProviderAndExternalPaymentId("YOOKASSA", "yk-foreign"))
                .thenReturn(Optional.empty());

        assertThatCode(() -> service.process("payment.succeeded", "yk-foreign"))
                .doesNotThrowAnyException();

        verifyNoInteractions(yooKassaClient, paymentEventRepository, orderStateService);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void process_transientVerifyFailure_propagates() {
        when(yooKassaClient.getPayment(PAYMENT_ID))
                .thenThrow(new YooKassaApiException("YooKassa getPayment failed with status 500", 500));

        assertThatThrownBy(() -> service.process("payment.succeeded", PAYMENT_ID))
                .isInstanceOf(YooKassaApiException.class);

        verifyNoInteractions(paymentEventRepository, orderStateService);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void process_illegalOrderTransition_ackedNotRethrown() {
        order.setStatus("cancelled");
        when(yooKassaClient.getPayment(PAYMENT_ID))
                .thenReturn(verified("succeeded", "2026-07-22T10:15:30Z"));
        when(orderStateService.transition(any(Order.class), eq(OrderState.PAID)))
                .thenThrow(new IllegalStateTransitionException("CANCELLED", "PAID"));

        assertThatCode(() -> service.process("payment.succeeded", PAYMENT_ID))
                .doesNotThrowAnyException();

        assertThat(payment.getStatus()).isEqualTo("succeeded");
        verify(paymentEventRepository).insertIfAbsent(
                any(UUID.class), eq("YOOKASSA"), eq("yk-1:succeeded"),
                eq("payment.succeeded"), eq(paymentRowId), any(), any(Instant.class));
        verify(paymentRepository).save(payment);
    }

    @Test
    void process_unexpectedVerifiedStatus_ignored() {
        when(yooKassaClient.getPayment(PAYMENT_ID)).thenReturn(verified("weird_status", null));

        service.process("payment.something", PAYMENT_ID);

        verifyNoInteractions(paymentEventRepository, orderStateService);
        verify(paymentRepository, never()).save(any());
    }

    @Test
    void process_pendingAfterSucceeded_doesNotDowngrade() {
        payment.setStatus("succeeded");

        PaymentWebhookService.Outcome outcome =
                service.applyVerifiedPayment("payment.pending", PAYMENT_ID, verified("pending", null));

        assertThat(outcome).isEqualTo(PaymentWebhookService.Outcome.APPLIED);
        assertThat(payment.getStatus()).isEqualTo("succeeded");
        verifyNoInteractions(yooKassaClient, orderStateService);
    }
}
