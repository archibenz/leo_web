package com.reinasleo.api.repository;

import com.reinasleo.api.model.ProductStockAlert;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.UUID;

public interface ProductStockAlertRepository extends JpaRepository<ProductStockAlert, UUID> {
    List<ProductStockAlert> findByProductId(String productId);
    List<ProductStockAlert> findByUserId(UUID userId);
    boolean existsByUserIdAndProductId(UUID userId, String productId);
    void deleteByUserIdAndProductId(UUID userId, String productId);
    void deleteByProductId(String productId);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM ProductStockAlert a WHERE a.userId = :userId")
    int deleteByUserId(@Param("userId") UUID userId);
}
