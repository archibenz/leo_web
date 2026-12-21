package com.reinasleo.api.client;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Позиция фискального чека 54-ФЗ (ОФД на стороне YooKassa).
 * vat_code 7 = НДС 5%; payment_subject commodity + payment_mode
 * full_payment — обычный товар с полной оплатой при заказе.
 */
public record YooKassaReceiptItem(
        String description,
        String quantity,
        YooKassaAmount amount,
        @JsonProperty("vat_code") int vatCode,
        @JsonProperty("payment_subject") String paymentSubject,
        @JsonProperty("payment_mode") String paymentMode
) {
    public static final int DEFAULT_VAT_CODE = 7;

    public static YooKassaReceiptItem commodity(String description, int quantity, YooKassaAmount unitAmount) {
        return commodity(description, quantity, unitAmount, DEFAULT_VAT_CODE);
    }

    public static YooKassaReceiptItem commodity(String description, int quantity, YooKassaAmount unitAmount, int vatCode) {
        return new YooKassaReceiptItem(description, quantity + ".00", unitAmount, vatCode, "commodity", "full_payment");
    }
}
