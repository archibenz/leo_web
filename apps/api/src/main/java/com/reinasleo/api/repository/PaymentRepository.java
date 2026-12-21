package com.reinasleo.api.repository;

import com.reinasleo.api.model.Payment;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PaymentRepository extends JpaRepository<Payment, UUID> {

    /**
     * Поиск Payment по provider + external_payment_id. Используется в
     * webhook handler'е для finding existing payment перед update.
     */
    Optional<Payment> findByProviderAndExternalPaymentId(String provider, String externalPaymentId);

    @Query("SELECT p.order.id FROM Payment p WHERE p.provider = :provider AND p.externalPaymentId = :externalPaymentId")
    Optional<UUID> findOrderIdByProviderAndExternalPaymentId(
            @Param("provider") String provider,
            @Param("externalPaymentId") String externalPaymentId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM Payment p WHERE p.provider = :provider AND p.externalPaymentId = :externalPaymentId")
    Optional<Payment> findByProviderAndExternalPaymentIdForUpdate(@Param("provider") String provider,
                                                                  @Param("externalPaymentId") String externalPaymentId);

    /**
     * Все payment attempts для конкретного order. Используется в админке
     * для просмотра истории попыток оплаты.
     */
    List<Payment> findByOrderIdOrderByCreatedAtDesc(UUID orderId);

    Optional<Payment> findTopByOrderIdOrderByCreatedAtDesc(UUID orderId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM Payment p WHERE p.order.id = :orderId ORDER BY p.createdAt DESC")
    List<Payment> findByOrderIdOrderByCreatedAtDescForUpdate(@Param("orderId") UUID orderId, Pageable pageable);

    List<Payment> findByOrderIdIn(Collection<UUID> orderIds);
}
