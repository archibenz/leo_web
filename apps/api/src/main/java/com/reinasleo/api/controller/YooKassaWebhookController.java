package com.reinasleo.api.controller;

import com.reinasleo.api.config.YooKassaProperties;
import com.reinasleo.api.service.PaymentWebhookService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/payments/yookassa/webhook")
public class YooKassaWebhookController {

    private static final int MAX_PAYMENT_ID_LENGTH = 255;

    private final PaymentWebhookService webhookService;
    private final YooKassaProperties yooKassaProperties;

    public YooKassaWebhookController(PaymentWebhookService webhookService,
                                     YooKassaProperties yooKassaProperties) {
        this.webhookService = webhookService;
        this.yooKassaProperties = yooKassaProperties;
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> handle(@RequestBody Map<String, Object> body) {
        if (!yooKassaProperties.enabled()) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of(
                    "message", "Checkout is disabled",
                    "error", "checkout_disabled"
            ));
        }
        String event = body.get("event") instanceof String s && !s.isBlank() ? s : null;
        String paymentId = null;
        if (body.get("object") instanceof Map<?, ?> object
                && object.get("id") instanceof String id
                && !id.isBlank()
                && id.length() <= MAX_PAYMENT_ID_LENGTH) {
            paymentId = id;
        }
        if (event == null || paymentId == null) {
            return ResponseEntity.badRequest().body(Map.of(
                    "message", "Malformed webhook payload",
                    "error", "malformed_webhook"
            ));
        }

        webhookService.process(event, paymentId);
        return ResponseEntity.ok(Map.of("status", "ok"));
    }
}
