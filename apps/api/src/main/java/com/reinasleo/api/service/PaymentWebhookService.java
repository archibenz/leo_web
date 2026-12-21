package com.reinasleo.api.service;

import com.fasterxml.jackson.core.JsonProcessingException;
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
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.PaymentEventRepository;
import com.reinasleo.api.repository.PaymentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Обработка YooKassa webhook-уведомлений и сверки из OrderExpirationSweeper
 * без удержания БД-транзакции и соединения пула на время внешнего HTTP-вызова.
 */
@Service
public class PaymentWebhookService {

    public enum Outcome {
        APPLIED,
        DUPLICATE,
        INTEGRITY_MISMATCH,
        SKIPPED
    }

    private static final Logger log = LoggerFactory.getLogger(PaymentWebhookService.class);

    private static final String PROVIDER = "YOOKASSA";
    private static final Set<String> KNOWN_STATUSES =
            Set.of("pending", "waiting_for_capture", "succeeded", "canceled");
    private static final Set<String> TERMINAL_PAYMENT_STATUSES =
            Set.of("succeeded", "canceled", "refunded", "failed");
    private static final Set<String> PROVIDER_TERMINAL_PAYMENT_STATUSES =
            Set.of("succeeded", "refunded", "canceled");
    private static final Set<OrderState> ORDER_PAYMENT_STATUS_MUTABLE_STATES =
            Set.of(OrderState.DRAFT, OrderState.AWAITING_PAYMENT, OrderState.PAYMENT_FAILED);

    private final YooKassaClient yooKassaClient;
    private final PaymentRepository paymentRepository;
    private final PaymentEventRepository paymentEventRepository;
    private final OrderRepository orderRepository;
    private final OrderStateService orderStateService;
    private final OrderStockService orderStockService;
    private final YooKassaProperties yooKassaProperties;
    private final TransactionTemplate transactionTemplate;
    private final ObjectMapper objectMapper;

    public PaymentWebhookService(YooKassaClient yooKassaClient,
                                 PaymentRepository paymentRepository,
                                 PaymentEventRepository paymentEventRepository,
                                 OrderRepository orderRepository,
                                 OrderStateService orderStateService,
                                 OrderStockService orderStockService,
                                 YooKassaProperties yooKassaProperties,
                                 TransactionTemplate transactionTemplate,
                                 ObjectMapper objectMapper) {
        this.yooKassaClient = yooKassaClient;
        this.paymentRepository = paymentRepository;
        this.paymentEventRepository = paymentEventRepository;
        this.orderRepository = orderRepository;
        this.orderStateService = orderStateService;
        this.orderStockService = orderStockService;
        this.yooKassaProperties = yooKassaProperties;
        this.transactionTemplate = transactionTemplate;
        this.objectMapper = objectMapper;
    }

    /**
     * Нормальное завершение = ack 200. Транспортная ошибка verify-запроса
     * пробрасывается (→ 502) — YooKassa повторит доставку позже.
     */
    public void process(String claimedEvent, String externalPaymentId) {
        if (!yooKassaProperties.enabled()) {
            return;
        }

        // Reject unknown or already-terminal external payment IDs locally before
        // calling YooKassa API so replayed/spoofed payloads never amplify outbound calls.
        Payment local = paymentRepository
                .findByProviderAndExternalPaymentId(PROVIDER, externalPaymentId)
                .orElse(null);
        if (local == null) {
            log.warn("Webhook for payment {} has no local payment row; skipping provider verify", externalPaymentId);
            return;
        }
        if (PROVIDER_TERMINAL_PAYMENT_STATUSES.contains(local.getStatus())
                && !("canceled".equals(local.getStatus()) && "payment.succeeded".equals(claimedEvent))) {
            log.info("Webhook for payment {} ignored: local status {} is already terminal",
                    externalPaymentId, local.getStatus());
            return;
        }

        YooKassaPaymentResponse verified;
        try {
            verified = yooKassaClient.getPayment(externalPaymentId);
        } catch (YooKassaApiException e) {
            if (e.isNotFound()) {
                log.warn("Webhook for payment {} unknown to YooKassa (claimed event {}); ignoring",
                        externalPaymentId, claimedEvent);
                return;
            }
            throw e;
        }

        applyVerifiedPayment(claimedEvent, externalPaymentId, verified);
    }

    public Outcome applyVerifiedPayment(String claimedEvent,
                                        String externalPaymentId,
                                        YooKassaPaymentResponse verified) {
        if (verified == null) {
            log.warn("Webhook for payment {}: empty verified response; ignoring", externalPaymentId);
            return Outcome.SKIPPED;
        }
        String status = verified.status();
        if (status == null || !KNOWN_STATUSES.contains(status)) {
            log.warn("Webhook for payment {}: unexpected verified status {}; ignoring", externalPaymentId, status);
            return Outcome.SKIPPED;
        }

        String externalEventId = externalPaymentId + ":" + status;
        Outcome outcome = transactionTemplate.execute(tx -> {
            // Scalar lookup solely to resolve orderId, then lock Order -> Payment
            // so Payment stays out of Hibernate's L1 cache until after Order is locked.
            UUID orderId = paymentRepository
                    .findOrderIdByProviderAndExternalPaymentId(PROVIDER, externalPaymentId)
                    .orElse(null);
            if (orderId == null) {
                log.error("Webhook for payment {} verified as {} but local row disappeared; ack",
                        externalPaymentId, status);
                return Outcome.SKIPPED;
            }

            Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
            if (order == null) {
                log.error("Webhook for payment {}: order {} disappeared; ack", externalPaymentId, orderId);
                return Outcome.SKIPPED;
            }

            Payment payment = paymentRepository
                    .findByProviderAndExternalPaymentIdForUpdate(PROVIDER, externalPaymentId)
                    .orElse(null);
            if (payment == null) {
                log.error("Webhook for payment {} disappeared after order {} lock; ack",
                        externalPaymentId, orderId);
                return Outcome.SKIPPED;
            }

            if (!verifyPaymentIntegrity(externalPaymentId, status, verified, payment, order)) {
                return Outcome.INTEGRITY_MISMATCH;
            }

            String rawPayloadJson = serializeSanitizedPayload(claimedEvent, externalPaymentId, status, verified, order);
            int inserted = paymentEventRepository.insertIfAbsent(
                    UUID.randomUUID(),
                    PROVIDER,
                    externalEventId,
                    "payment." + status,
                    payment.getId(),
                    rawPayloadJson,
                    Instant.now());
            if (inserted == 0) {
                log.info("Webhook event {} already processed; ack", externalEventId);
                return Outcome.DUPLICATE;
            }

            OrderState currentOrderState = OrderState.fromDbValue(order.getStatus());
            boolean canUpdateOrderPaymentStatus = ORDER_PAYMENT_STATUS_MUTABLE_STATES.contains(currentOrderState);

            switch (status) {
                case "succeeded" -> {
                    payment.setStatus("succeeded");
                    payment.setCapturedAt(parseInstant(verified.capturedAt()));
                    order.setPaymentStatus("succeeded");
                    transitionSafely(order, OrderState.PAID, externalPaymentId);
                }
                case "canceled" -> {
                    if (!"succeeded".equals(payment.getStatus()) && !"refunded".equals(payment.getStatus())) {
                        payment.setStatus("canceled");
                        if (canUpdateOrderPaymentStatus) {
                            order.setPaymentStatus("canceled");
                        }
                        boolean transitioned = transitionSafely(order, OrderState.PAYMENT_FAILED, externalPaymentId);
                        OrderState after = OrderState.fromDbValue(order.getStatus());
                        if (transitioned || after == OrderState.PAYMENT_FAILED || after == OrderState.CANCELLED) {
                            orderStockService.releaseStockIfHeld(order);
                        }
                    }
                }
                default -> {
                    if (!TERMINAL_PAYMENT_STATUSES.contains(payment.getStatus())) {
                        payment.setStatus(status);
                        if (canUpdateOrderPaymentStatus) {
                            order.setPaymentStatus(status);
                        }
                    }
                }
            }
            paymentRepository.save(payment);
            orderRepository.save(order);
            log.info("Webhook processed: payment {} -> {}", externalPaymentId, status);
            return Outcome.APPLIED;
        });
        return outcome == null ? Outcome.SKIPPED : outcome;
    }

    private boolean verifyPaymentIntegrity(String externalPaymentId,
                                           String status,
                                           YooKassaPaymentResponse verified,
                                           Payment payment,
                                           Order order) {
        if (!externalPaymentId.equals(verified.id())) {
            log.error("Webhook payment id mismatch: expected={} actual={}", externalPaymentId, verified.id());
            return false;
        }
        if ("succeeded".equals(status) || "canceled".equals(status)) {
            if (order.getId() == null || verified.metadata() == null
                    || !order.getId().toString().equals(verified.metadata().get("orderId"))) {
                log.error("Webhook for payment {}: metadata.orderId mismatch (expected={}, actual={})",
                        externalPaymentId, order.getId(),
                        verified.metadata() == null ? null : verified.metadata().get("orderId"));
                return false;
            }
            YooKassaAmount amount = verified.amount();
            if (amount == null || !"RUB".equals(amount.currency()) || amount.value() == null) {
                log.error("Webhook for payment {}: invalid amount/currency ({})", externalPaymentId, amount);
                return false;
            }
            BigDecimal verifiedAmount;
            try {
                verifiedAmount = new BigDecimal(amount.value());
            } catch (NumberFormatException e) {
                log.error("Webhook for payment {}: unparseable amount {}", externalPaymentId, amount.value());
                return false;
            }
            if (verifiedAmount.compareTo(payment.getAmount()) != 0
                    || verifiedAmount.compareTo(order.getTotal()) != 0) {
                log.error("Webhook for payment {}: amount mismatch (verified={}, payment={}, order={})",
                        externalPaymentId, verifiedAmount, payment.getAmount(), order.getTotal());
                return false;
            }
        }
        if ("succeeded".equals(status) && !verified.paid()) {
            log.error("Webhook for payment {}: status=succeeded but paid=false", externalPaymentId);
            return false;
        }
        return true;
    }

    private String serializeSanitizedPayload(String claimedEvent,
                                             String externalPaymentId,
                                             String status,
                                             YooKassaPaymentResponse verified,
                                             Order order) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("event", claimedEvent == null ? "" : claimedEvent);
        payload.put("objectId", externalPaymentId);
        payload.put("verifiedStatus", status);
        payload.put("paid", verified.paid());
        payload.put("amount", verified.amount() != null ? verified.amount().value() : null);
        payload.put("currency", verified.amount() != null ? verified.amount().currency() : null);
        payload.put("orderId", order.getId() != null ? order.getId().toString() : null);
        try {
            return objectMapper.writeValueAsString(payload);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to serialize sanitized payment event payload", e);
        }
    }

    private boolean transitionSafely(Order order, OrderState target, String externalPaymentId) {
        try {
            orderStateService.transition(order, target);
            return true;
        } catch (IllegalStateTransitionException e) {
            log.error("Webhook for payment {}: order {} cannot transition {} -> {}; manual reconciliation needed",
                    externalPaymentId, order.getId(), e.getFromState(), e.getToState());
            return false;
        }
    }

    private static Instant parseInstant(String value) {
        if (value == null || value.isBlank()) {
            return Instant.now();
        }
        try {
            return Instant.parse(value);
        } catch (DateTimeParseException e) {
            log.warn("Unparseable captured_at from YooKassa: {}; using now()", value);
            return Instant.now();
        }
    }
}
