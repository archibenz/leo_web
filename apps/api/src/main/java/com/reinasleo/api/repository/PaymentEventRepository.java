package com.reinasleo.api.repository;

import com.reinasleo.api.model.PaymentEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface PaymentEventRepository extends JpaRepository<PaymentEvent, UUID> {

    /**
     * Check: event уже обработан? Используется как fallback к atomic insert
     * pattern (на случай если ON CONFLICT timing edge case проявится).
     * Основная проверка идёт через UNIQUE constraint в DB.
     */
    Optional<PaymentEvent> findByProviderAndExternalEventId(String provider, String externalEventId);

    @Modifying
    @Query(value = """
            INSERT INTO payment_events (id, provider, external_event_id, event_type, payment_id, raw_payload, received_at)
            VALUES (:id, :provider, :externalEventId, :eventType, :paymentId, CAST(:rawPayload AS jsonb), :receivedAt)
            ON CONFLICT DO NOTHING
            """, nativeQuery = true)
    int insertIfAbsent(@Param("id") UUID id,
                       @Param("provider") String provider,
                       @Param("externalEventId") String externalEventId,
                       @Param("eventType") String eventType,
                       @Param("paymentId") UUID paymentId,
                       @Param("rawPayload") String rawPayload,
                       @Param("receivedAt") Instant receivedAt);
}
