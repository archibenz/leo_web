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
import java.util.regex.Pattern;

@RestController
@RequestMapping("/api/payments/yookassa/webhook")
public class YooKassaWebhookController {

    // 235 leaves headroom for ":waiting_for_capture" (20 chars) within VARCHAR(255).
    private static final Pattern EVENT_PATTERN = Pattern.compile("\\A[a-z0-9._-]{1,64}\\z");
    private static final Pattern PAYMENT_ID_PATTERN = Pattern.compile("\\A[A-Za-z0-9_-]{1,235}\\z");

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
        String event = body.get("event") instanceof String s && EVENT_PATTERN.matcher(s).matches() ? s : null;
        String paymentId = null;
        if (body.get("object") instanceof Map<?, ?> object
                && object.get("id") instanceof String id
                && PAYMENT_ID_PATTERN.matcher(id).matches()) {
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
