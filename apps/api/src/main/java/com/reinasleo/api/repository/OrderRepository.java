package com.reinasleo.api.repository;

import com.reinasleo.api.model.Order;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface OrderRepository extends JpaRepository<Order, UUID> {
    @EntityGraph(attributePaths = {"items", "items.product"})
    List<Order> findByUserIdOrderByCreatedAtDesc(UUID userId);

    // Hard cap for the display path /api/me/orders — prevents memory cliffs
    // for accounts with thousands of orders. exportAccountData (GDPR) still
    // uses the unbounded query above intentionally.
    @EntityGraph(attributePaths = {"items", "items.product"})
    List<Order> findTop50ByUserIdOrderByCreatedAtDesc(UUID userId);

    long countByCreatedAtAfter(Instant since);

    @Query("""
            SELECT COALESCE(SUM(o.total), 0)
            FROM Order o
            WHERE o.status IN (
                'paid', 'awaiting_shipment', 'label_created',
                'handed_over', 'shipped', 'in_transit',
                'ready_for_pickup', 'delivered'
            )
            """)
    BigDecimal sumTotalRevenue();

    @Query("""
            SELECT COALESCE(SUM(o.total), 0)
            FROM Order o
            WHERE o.status IN (
                'paid', 'awaiting_shipment', 'label_created',
                'handed_over', 'shipped', 'in_transit',
                'ready_for_pickup', 'delivered'
            )
              AND o.createdAt > :since
            """)
    BigDecimal sumRevenueAfter(@Param("since") Instant since);

    @EntityGraph(attributePaths = {"user", "items"})
    List<Order> findTop10ByOrderByCreatedAtDesc();

    // Снимки заказов для приёма аналитики (SiteOrderPublisher): позиции и
    // товары тянутся сразу, чтобы снимок собирался без ленивых догрузок.
    @EntityGraph(attributePaths = {"items", "items.product"})
    List<Order> findByIdIn(Collection<UUID> ids);

    @EntityGraph(attributePaths = {"items", "items.product"})
    List<Order> findByUpdatedAtGreaterThanEqual(Instant since);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT o FROM Order o WHERE o.id = :id")
    Optional<Order> findByIdForUpdate(@Param("id") UUID id);

    Optional<Order> findByIdempotencyKey(String idempotencyKey);

    @Query("SELECT o.id FROM Order o WHERE o.status = 'draft' AND o.stockReleased = false AND o.createdAt < :cutoff ORDER BY o.createdAt ASC, o.id ASC")
    List<UUID> findExpiredDraftIds(@Param("cutoff") Instant cutoff, Pageable pageable);

    @Query("""
            SELECT o.id FROM Order o
            WHERE o.status = 'draft'
              AND o.stockReleased = false
              AND o.createdAt < :cutoff
              AND (o.createdAt > :afterTime OR (o.createdAt = :afterTime AND o.id > :afterId))
            ORDER BY o.createdAt ASC, o.id ASC
            """)
    List<UUID> findExpiredDraftIdsAfter(@Param("cutoff") Instant cutoff,
                                        @Param("afterTime") Instant afterTime,
                                        @Param("afterId") UUID afterId,
                                        Pageable pageable);

    @Query("SELECT o.id FROM Order o WHERE o.status IN ('awaiting_payment', 'pending') AND o.stockReleased = false AND o.createdAt < :cutoff ORDER BY o.createdAt ASC, o.id ASC")
    List<UUID> findExpiredAwaitingPaymentIds(@Param("cutoff") Instant cutoff, Pageable pageable);

    @Query("""
            SELECT o.id FROM Order o
            WHERE o.status IN ('awaiting_payment', 'pending')
              AND o.stockReleased = false
              AND o.createdAt < :cutoff
              AND (o.createdAt > :afterTime OR (o.createdAt = :afterTime AND o.id > :afterId))
            ORDER BY o.createdAt ASC, o.id ASC
            """)
    List<UUID> findExpiredAwaitingPaymentIdsAfter(@Param("cutoff") Instant cutoff,
                                                  @Param("afterTime") Instant afterTime,
                                                  @Param("afterId") UUID afterId,
                                                  Pageable pageable);
}
