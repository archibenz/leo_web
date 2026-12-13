package com.reinasleo.api.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.util.UriUtils;

import java.nio.charset.StandardCharsets;

/**
 * Canonicalizes request paths for servlet filters that run before Spring MVC routing,
 * preventing percent-encoded ASCII or matrix-parameter bypasses of exact/prefix matchers.
 */
public final class RequestPaths {

    private RequestPaths() {
    }

    public static String normalizedPath(HttpServletRequest request) {
        String raw = request.getRequestURI();
        if (raw == null || raw.isEmpty()) {
            return "";
        }
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && raw.startsWith(contextPath)) {
            raw = raw.substring(contextPath.length());
        }
        String decoded;
        if (raw.indexOf('%') >= 0) {
            try {
                decoded = UriUtils.decode(raw, StandardCharsets.UTF_8);
            } catch (IllegalArgumentException ignored) {
                decoded = raw;
            }
        } else {
            decoded = raw;
        }
        if (decoded.indexOf(';') < 0) {
            return decoded;
        }
        StringBuilder cleaned = new StringBuilder(decoded.length());
        boolean skippingMatrix = false;
        for (int i = 0; i < decoded.length(); i++) {
            char c = decoded.charAt(i);
            if (c == '/') {
                skippingMatrix = false;
                cleaned.append(c);
            } else if (c == ';') {
                skippingMatrix = true;
            } else if (!skippingMatrix) {
                cleaned.append(c);
            }
        }
        return cleaned.toString();
    }
}
