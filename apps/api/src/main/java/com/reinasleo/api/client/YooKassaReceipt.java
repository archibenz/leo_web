package com.reinasleo.api.client;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.List;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record YooKassaReceipt(
        YooKassaReceiptCustomer customer,
        List<YooKassaReceiptItem> items,
        @JsonProperty("tax_system_code") Integer taxSystemCode
) {
    public YooKassaReceipt(YooKassaReceiptCustomer customer, List<YooKassaReceiptItem> items) {
        this(customer, items, null);
    }
}
