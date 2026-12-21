package com.reinasleo.api.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

/**
 * Конфиг YooKassa checkout. enabled=false (дефолт) — фича выключена: POST
 * /api/checkout отвечает 503, приложение стартует без YooKassa credentials.
 * При enabled=true отсутствующие credentials валят старт (fail-fast вместо
 * первой упавшей оплаты в проде).
 */
@ConfigurationProperties(prefix = "yookassa")
public record YooKassaProperties(
        String shopId,
        String secretKey,
        boolean enabled,
        String returnUrlBase,
        Integer vatCode,
        Integer taxSystemCode,
        Integer draftExpirationMinutes,
        Integer paymentReconcileMinutes,
        Integer paymentHardExpirationHours
) {

    @ConstructorBinding
    public YooKassaProperties {
        if (enabled) {
            if (shopId == null || shopId.isBlank()) {
                throw new IllegalStateException(
                        "YOOKASSA_SHOP_ID is required when CHECKOUT_ENABLED=true; refusing to start");
            }
            if (secretKey == null || secretKey.isBlank()) {
                throw new IllegalStateException(
                        "YOOKASSA_SECRET_KEY is required when CHECKOUT_ENABLED=true; refusing to start");
            }
        }
        if (returnUrlBase == null || returnUrlBase.isBlank()) {
            returnUrlBase = "https://reinasleo.com";
        } else {
            returnUrlBase = returnUrlBase.trim();
            while (returnUrlBase.endsWith("/")) {
                returnUrlBase = returnUrlBase.substring(0, returnUrlBase.length() - 1);
            }
            if (returnUrlBase.isBlank()) {
                returnUrlBase = "https://reinasleo.com";
            }
        }
        if (vatCode == null) {
            vatCode = 7;
        } else if (vatCode < 1 || vatCode > 12) {
            throw new IllegalStateException("YOOKASSA_VAT_CODE must be in range 1..12, got " + vatCode);
        }
        if (taxSystemCode != null && (taxSystemCode < 1 || taxSystemCode > 6)) {
            throw new IllegalStateException("YOOKASSA_TAX_SYSTEM_CODE must be in range 1..6, got " + taxSystemCode);
        }
        if (draftExpirationMinutes == null) {
            draftExpirationMinutes = 5;
        } else if (draftExpirationMinutes < 1) {
            throw new IllegalStateException(
                    "YOOKASSA_DRAFT_EXPIRATION_MINUTES must be >= 1, got " + draftExpirationMinutes);
        }
        if (paymentReconcileMinutes == null) {
            paymentReconcileMinutes = 65;
        } else if (paymentReconcileMinutes < 5) {
            throw new IllegalStateException(
                    "YOOKASSA_PAYMENT_RECONCILE_MINUTES must be >= 5, got " + paymentReconcileMinutes);
        }
        if (paymentHardExpirationHours == null) {
            paymentHardExpirationHours = 24;
        } else if (paymentHardExpirationHours < 1) {
            throw new IllegalStateException(
                    "YOOKASSA_PAYMENT_HARD_EXPIRATION_HOURS must be >= 1, got " + paymentHardExpirationHours);
        }
    }

    public YooKassaProperties(String shopId, String secretKey, boolean enabled, String returnUrlBase) {
        this(shopId, secretKey, enabled, returnUrlBase, 7, 3, 5, 65, 24);
    }
}
