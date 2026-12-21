package com.reinasleo.api.service;

import com.reinasleo.api.client.YooKassaApiException;
import com.reinasleo.api.client.YooKassaClient;
import com.reinasleo.api.client.YooKassaPaymentResponse;
import com.reinasleo.api.config.YooKassaProperties;
import com.reinasleo.api.model.Order;
import com.reinasleo.api.model.OrderState;
import com.reinasleo.api.model.Payment;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.PaymentRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Periodically cancels abandoned DRAFT orders and reconciles stale unpaid
 * orders against YooKassa using keyset pagination and per-order backoff so
 * skipped or failing rows never starve newer orders.
 */
@Service
public class OrderExpirationSweeper {

    private static final Logger log = LoggerFactory.getLogger(OrderExpirationSweeper.class);
    static final int BATCH_SIZE = 50;
    static final int MAX_INSPECTED_PER_SWEEP = 200;
    static final Duration BACKOFF_PENDING = Duration.ofMinutes(15);
    static final Duration BACKOFF_TRANSIENT_ERROR = Duration.ofMinutes(10);
    static final Duration BACKOFF_INTEGRITY_OR_CAPTURE_HOLD = Duration.ofMinutes(60);
    static final Duration BACKOFF_DRAFT_ERROR = Duration.ofMinutes(5);
    private static final String RECONCILE_EVENT = "sweeper.reconcile";

    private final OrderRepository orderRepository;
    private final PaymentRepository paymentRepository;
    private final OrderStateService orderStateService;
    private final OrderStockService orderStockService;
    private final PaymentWebhookService paymentWebhookService;
    private final YooKassaClient yooKassaClient;
    private final YooKassaProperties properties;
    private final TransactionTemplate transactionTemplate;
    private final ConcurrentHashMap<UUID, Instant> nextReconcileAt = new ConcurrentHashMap<>();

    public OrderExpirationSweeper(OrderRepository orderRepository,
                                  PaymentRepository paymentRepository,
                                  OrderStateService orderStateService,
                                  OrderStockService orderStockService,
                                  PaymentWebhookService paymentWebhookService,
                                  YooKassaClient yooKassaClient,
                                  YooKassaProperties properties,
                                  TransactionTemplate transactionTemplate) {
        this.orderRepository = orderRepository;
        this.paymentRepository = paymentRepository;
        this.orderStateService = orderStateService;
        this.orderStockService = orderStockService;
        this.paymentWebhookService = paymentWebhookService;
        this.yooKassaClient = yooKassaClient;
        this.properties = properties;
        this.transactionTemplate = transactionTemplate;
    }

    @Scheduled(fixedDelayString = "${yookassa.sweep-interval-ms:60000}",
               initialDelayString = "${yookassa.sweep-interval-ms:60000}")
    public void sweep() {
        if (!properties.enabled()) {
            return;
        }
        Instant now = Instant.now();
        sweepExpiredDrafts(now);
        sweepExpiredAwaitingPayments(now);
    }

    void sweepExpiredDrafts(Instant now) {
        pruneExpiredBackoffs(now);
        Instant cutoff = now.minus(properties.draftExpirationMinutes(), ChronoUnit.MINUTES);
        Instant afterTime = null;
        UUID afterId = null;
        int inspected = 0;

        while (inspected < MAX_INSPECTED_PER_SWEEP) {
            PageRequest pageRequest = PageRequest.of(0, BATCH_SIZE);
            List<UUID> draftIds = (afterTime == null || afterId == null)
                    ? orderRepository.findExpiredDraftIds(cutoff, pageRequest)
                    : orderRepository.findExpiredDraftIdsAfter(cutoff, afterTime, afterId, pageRequest);
            if (draftIds.isEmpty()) {
                break;
            }

            UUID lastId = draftIds.get(draftIds.size() - 1);
            Instant lastCreatedAt = null;
            for (UUID orderId : draftIds) {
                if (inspected >= MAX_INSPECTED_PER_SWEEP) {
                    break;
                }
                inspected++;
                if (isBackedOff(orderId, now)) {
                    continue;
                }
                try {
                    Instant createdAt = transactionTemplate.execute(tx -> {
                        Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
                        if (order == null) {
                            return null;
                        }
                        Instant rowCreatedAt = order.getCreatedAt();
                        if (OrderState.fromDbValue(order.getStatus()) != OrderState.DRAFT) {
                            return rowCreatedAt;
                        }
                        orderStockService.releaseStockIfHeld(order);
                        order.setIdempotencyKey(null);
                        order.setIdempotencyRequestHash(null);
                        orderStateService.transition(order, OrderState.CANCELLED);
                        orderRepository.save(order);
                        log.info("Expired draft order {} cancelled and stock released", orderId);
                        return rowCreatedAt;
                    });
                    if (orderId.equals(lastId)) {
                        lastCreatedAt = createdAt;
                    }
                    nextReconcileAt.remove(orderId);
                } catch (RuntimeException e) {
                    log.error("Failed to expire draft order {}", orderId, e);
                    scheduleBackoff(orderId, now, BACKOFF_DRAFT_ERROR);
                }
            }

            if (draftIds.size() < BATCH_SIZE || inspected >= MAX_INSPECTED_PER_SWEEP) {
                break;
            }
            if (lastCreatedAt == null) {
                lastCreatedAt = lookupCreatedAtSafely(lastId);
            }
            if (lastCreatedAt == null) {
                break;
            }
            afterTime = lastCreatedAt;
            afterId = lastId;
        }
    }

    void sweepExpiredAwaitingPayments(Instant now) {
        pruneExpiredBackoffs(now);
        Instant reconcileCutoff = now.minus(properties.paymentReconcileMinutes(), ChronoUnit.MINUTES);
        Instant hardCutoff = now.minus(properties.paymentHardExpirationHours(), ChronoUnit.HOURS);
        Instant afterTime = null;
        UUID afterId = null;
        int inspected = 0;

        while (inspected < MAX_INSPECTED_PER_SWEEP) {
            PageRequest pageRequest = PageRequest.of(0, BATCH_SIZE);
            List<UUID> orderIds = (afterTime == null || afterId == null)
                    ? orderRepository.findExpiredAwaitingPaymentIds(reconcileCutoff, pageRequest)
                    : orderRepository.findExpiredAwaitingPaymentIdsAfter(reconcileCutoff, afterTime, afterId, pageRequest);
            if (orderIds.isEmpty()) {
                break;
            }

            UUID lastId = orderIds.get(orderIds.size() - 1);
            Instant lastOrderCreatedAt = null;
            for (UUID orderId : orderIds) {
                if (inspected >= MAX_INSPECTED_PER_SWEEP) {
                    break;
                }
                inspected++;
                if (isBackedOff(orderId, now)) {
                    continue;
                }
                try {
                    AwaitingSnapshot snapshot = transactionTemplate.execute(tx -> {
                        Order order = orderRepository.findById(orderId).orElse(null);
                        if (order == null) {
                            return null;
                        }
                        Instant orderCreatedAt = order.getCreatedAt();
                        if (OrderState.fromDbValue(order.getStatus()) != OrderState.AWAITING_PAYMENT) {
                            return new AwaitingSnapshot(orderCreatedAt, orderCreatedAt, null, false);
                        }
                        Payment latestPayment = paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(orderId)
                                .orElse(null);
                        Instant paymentCreatedAt = latestPayment == null ? null : latestPayment.getCreatedAt();
                        Instant effectiveCreatedAt = (paymentCreatedAt != null
                                && (orderCreatedAt == null || paymentCreatedAt.isAfter(orderCreatedAt)))
                                ? paymentCreatedAt
                                : orderCreatedAt;
                        String externalPaymentId = latestPayment == null ? null : latestPayment.getExternalPaymentId();
                        return new AwaitingSnapshot(orderCreatedAt, effectiveCreatedAt, externalPaymentId, true);
                    });
                    if (snapshot == null) {
                        nextReconcileAt.remove(orderId);
                        continue;
                    }
                    if (orderId.equals(lastId)) {
                        lastOrderCreatedAt = snapshot.orderCreatedAt();
                    }
                    if (!snapshot.awaitingPayment()) {
                        nextReconcileAt.remove(orderId);
                        continue;
                    }
                    if (snapshot.effectiveCreatedAt() != null && !snapshot.effectiveCreatedAt().isBefore(reconcileCutoff)) {
                        scheduleBackoff(orderId, now, BACKOFF_PENDING);
                        continue;
                    }

                    if (snapshot.externalPaymentId() != null) {
                        reconcileWithProvider(orderId, snapshot, now, hardCutoff);
                    } else if (snapshot.effectiveCreatedAt() != null && snapshot.effectiveCreatedAt().isBefore(hardCutoff)) {
                        if (cancelAndRelease(orderId, null, "no payment row past hard expiration")) {
                            nextReconcileAt.remove(orderId);
                        }
                    } else {
                        scheduleBackoff(orderId, now, BACKOFF_PENDING);
                    }
                } catch (RuntimeException e) {
                    log.error("Failed to reconcile awaiting payment order {}", orderId, e);
                    scheduleBackoff(orderId, now, BACKOFF_TRANSIENT_ERROR);
                }
            }

            if (orderIds.size() < BATCH_SIZE || inspected >= MAX_INSPECTED_PER_SWEEP) {
                break;
            }
            if (lastOrderCreatedAt == null) {
                lastOrderCreatedAt = lookupCreatedAtSafely(lastId);
            }
            if (lastOrderCreatedAt == null) {
                break;
            }
            afterTime = lastOrderCreatedAt;
            afterId = lastId;
        }
    }

    private void reconcileWithProvider(UUID orderId, AwaitingSnapshot snapshot, Instant now, Instant hardCutoff) {
        String externalPaymentId = snapshot.externalPaymentId();
        YooKassaPaymentResponse verified;
        try {
            verified = yooKassaClient.getPayment(externalPaymentId);
        } catch (YooKassaApiException e) {
            if (e.isNotFound()) {
                cancelAndRelease(orderId, externalPaymentId, "payment not found in YooKassa");
                nextReconcileAt.remove(orderId);
            } else {
                log.warn("YooKassa reconcile failed for order {} payment {} (status={}); backing off",
                        orderId, externalPaymentId, e.getStatus());
                scheduleBackoff(orderId, now, BACKOFF_TRANSIENT_ERROR);
            }
            return;
        }

        if (verified == null) {
            log.warn("YooKassa reconcile returned null for order {} payment {}; backing off",
                    orderId, externalPaymentId);
            scheduleBackoff(orderId, now, BACKOFF_TRANSIENT_ERROR);
            return;
        }

        String status = verified.status();
        if ("succeeded".equals(status) || "canceled".equals(status)) {
            PaymentWebhookService.Outcome outcome =
                    paymentWebhookService.applyVerifiedPayment(RECONCILE_EVENT, externalPaymentId, verified);
            if (outcome == PaymentWebhookService.Outcome.INTEGRITY_MISMATCH) {
                log.error("Sweeper integrity mismatch for order {} payment {}; backing off {}m",
                        orderId, externalPaymentId, BACKOFF_INTEGRITY_OR_CAPTURE_HOLD.toMinutes());
                scheduleBackoff(orderId, now, BACKOFF_INTEGRITY_OR_CAPTURE_HOLD);
            } else {
                nextReconcileAt.remove(orderId);
            }
        } else if ("waiting_for_capture".equals(status)) {
            if (snapshot.effectiveCreatedAt() != null && snapshot.effectiveCreatedAt().isBefore(hardCutoff)) {
                log.error("Order {} payment {} still waiting_for_capture past hard expiration; "
                        + "manual reconciliation required without cancelling or releasing stock",
                        orderId, externalPaymentId);
                scheduleBackoff(orderId, now, BACKOFF_INTEGRITY_OR_CAPTURE_HOLD);
            } else {
                scheduleBackoff(orderId, now, BACKOFF_PENDING);
            }
        } else if ("pending".equals(status)) {
            if (snapshot.effectiveCreatedAt() != null && snapshot.effectiveCreatedAt().isBefore(hardCutoff)) {
                cancelAndRelease(orderId, externalPaymentId, "payment still pending past hard expiration");
                nextReconcileAt.remove(orderId);
            } else {
                scheduleBackoff(orderId, now, BACKOFF_PENDING);
            }
        }
    }

    private boolean cancelAndRelease(UUID orderId, String expectedExternalPaymentId, String reason) {
        Boolean cancelled = transactionTemplate.execute(tx -> {
            Order order = orderRepository.findByIdForUpdate(orderId).orElse(null);
            if (order == null || OrderState.fromDbValue(order.getStatus()) != OrderState.AWAITING_PAYMENT) {
                return false;
            }
            if (expectedExternalPaymentId != null) {
                List<Payment> latestPayments = paymentRepository.findByOrderIdOrderByCreatedAtDescForUpdate(
                        orderId, PageRequest.of(0, 1));
                if (latestPayments.isEmpty()) {
                    return false;
                }
                Payment payment = latestPayments.get(0);
                if (!expectedExternalPaymentId.equals(payment.getExternalPaymentId())
                        || "succeeded".equals(payment.getStatus())
                        || "refunded".equals(payment.getStatus())
                        || "waiting_for_capture".equals(payment.getStatus())) {
                    return false;
                }
                payment.setStatus("canceled");
                paymentRepository.save(payment);
                order.setPaymentStatus("canceled");
            } else if (paymentRepository.findTopByOrderIdOrderByCreatedAtDesc(orderId).isPresent()) {
                return false;
            }
            orderStockService.releaseStockIfHeld(order);
            orderStateService.transition(order, OrderState.CANCELLED);
            orderRepository.save(order);
            log.warn("Order {} cancelled by sweeper ({})", orderId, reason);
            return true;
        });
        return Boolean.TRUE.equals(cancelled);
    }

    private Instant lookupCreatedAtSafely(UUID orderId) {
        try {
            return orderRepository.findById(orderId).map(Order::getCreatedAt).orElse(null);
        } catch (RuntimeException e) {
            log.warn("Failed to look up cursor timestamp for order {}", orderId, e);
            return null;
        }
    }

    private void pruneExpiredBackoffs(Instant now) {
        nextReconcileAt.entrySet().removeIf(entry -> !entry.getValue().isAfter(now));
    }

    private boolean isBackedOff(UUID orderId, Instant now) {
        Instant retryAt = nextReconcileAt.get(orderId);
        return retryAt != null && retryAt.isAfter(now);
    }

    private void scheduleBackoff(UUID orderId, Instant now, Duration duration) {
        nextReconcileAt.put(orderId, now.plus(duration));
    }

    private record AwaitingSnapshot(
            Instant orderCreatedAt,
            Instant effectiveCreatedAt,
            String externalPaymentId,
            boolean awaitingPayment
    ) { }
}
