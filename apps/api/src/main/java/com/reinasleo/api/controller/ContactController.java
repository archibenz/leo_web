package com.reinasleo.api.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.reinasleo.api.dto.ContactRequest;
import com.reinasleo.api.model.ContactMessage;
import com.reinasleo.api.service.ContactService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/contact")
public class ContactController {

    static final int MAX_BODY_BYTES = 16 * 1024;

    private final ContactService contactService;
    private final ObjectMapper objectMapper;
    private final Validator validator;

    public ContactController(ContactService contactService,
                             ObjectMapper objectMapper,
                             Validator validator) {
        this.contactService = contactService;
        this.objectMapper = objectMapper;
        this.validator = validator;
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> submit(HttpServletRequest request) {
        if (request.getContentLengthLong() > MAX_BODY_BYTES) {
            return payloadTooLarge();
        }

        byte[] raw;
        try {
            raw = request.getInputStream().readNBytes(MAX_BODY_BYTES + 1);
        } catch (IOException e) {
            return malformedBody();
        }
        if (raw.length > MAX_BODY_BYTES) {
            return payloadTooLarge();
        }

        ContactRequest contactRequest;
        try {
            contactRequest = objectMapper.readValue(raw, ContactRequest.class);
        } catch (IOException e) {
            return malformedBody();
        }
        if (contactRequest == null) {
            return malformedBody();
        }

        Set<ConstraintViolation<ContactRequest>> violations = validator.validate(contactRequest);
        if (!violations.isEmpty()) {
            List<Map<String, String>> errors = violations.stream()
                    .map(v -> Map.of(
                            "field", v.getPropertyPath().toString(),
                            "message", v.getMessage()))
                    .toList();
            return ResponseEntity.badRequest()
                    .cacheControl(CacheControl.noStore())
                    .body(Map.of("message", "Validation failed", "errors", errors));
        }

        ContactMessage saved = contactService.save(contactRequest);
        Map<String, Object> body = Map.of(
                "status", "received",
                "id", saved.id(),
                "receivedAt", saved.receivedAt()
        );
        return ResponseEntity
                .ok()
                .cacheControl(CacheControl.noStore())
                .body(body);
    }

    private static ResponseEntity<Map<String, Object>> payloadTooLarge() {
        return ResponseEntity.status(HttpStatus.PAYLOAD_TOO_LARGE)
                .cacheControl(CacheControl.noStore())
                .body(Map.of("error", "payload_too_large", "message", "Request body too large"));
    }

    private static ResponseEntity<Map<String, Object>> malformedBody() {
        return ResponseEntity.badRequest()
                .cacheControl(CacheControl.noStore())
                .body(Map.of("error", "malformed_body", "message", "Malformed request body"));
    }
}
