package com.reinasleo.api.controller;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.reinasleo.api.dto.storefront.StorefrontResponse;
import com.reinasleo.api.service.StorefrontService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

@RestController
@RequestMapping("/api/catalog")
public class StorefrontController {

    private static final String CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300";

    private record CachedEtag(StorefrontResponse ref, String etag) {}

    private final StorefrontService storefrontService;
    private final ObjectMapper objectMapper;
    private volatile CachedEtag cachedEtag;

    public StorefrontController(StorefrontService storefrontService, ObjectMapper objectMapper) {
        this.storefrontService = storefrontService;
        this.objectMapper = objectMapper;
    }

    @GetMapping("/storefront")
    public ResponseEntity<StorefrontResponse> storefront(
            @RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String ifNoneMatch) {
        StorefrontResponse response = storefrontService.getStorefront();
        String etag = etagFor(response);
        if (matchesIfNoneMatch(ifNoneMatch, etag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED)
                    .eTag(etag)
                    .header(HttpHeaders.CACHE_CONTROL, CACHE_CONTROL)
                    .build();
        }
        return ResponseEntity.ok()
                .eTag(etag)
                .header(HttpHeaders.CACHE_CONTROL, CACHE_CONTROL)
                .body(response);
    }

    private String etagFor(StorefrontResponse response) {
        CachedEtag current = cachedEtag;
        if (current != null && current.ref() == response) {
            return current.etag();
        }
        String computed = computeEtag(response);
        cachedEtag = new CachedEtag(response, computed);
        return computed;
    }

    private String computeEtag(StorefrontResponse response) {
        byte[] json;
        try {
            json = objectMapper.writeValueAsBytes(response);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to serialize storefront response for ETag", e);
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(json);
            return "\"sha256-" + HexFormat.of().formatHex(digest, 0, 16) + "\"";
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 MessageDigest unavailable", e);
        }
    }

    private static boolean matchesIfNoneMatch(String header, String etag) {
        if (header == null || header.isBlank()) {
            return false;
        }
        String target = stripWeakPrefix(etag.trim());
        for (String candidate : header.split(",")) {
            String token = candidate.trim();
            if ("*".equals(token) || target.equals(stripWeakPrefix(token))) {
                return true;
            }
        }
        return false;
    }

    private static String stripWeakPrefix(String token) {
        return token.startsWith("W/") ? token.substring(2).trim() : token;
    }
}
