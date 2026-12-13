package com.reinasleo.api.security;

import jakarta.servlet.http.HttpServletRequest;

/**
 * Resolves the effective client IP for rate limiting, trusting proxy headers only
 * when the immediate peer is loopback (local nginx).
 */
public final class ClientIpResolver {

    private ClientIpResolver() {
    }

    public static String resolve(HttpServletRequest request) {
        String remote = request.getRemoteAddr();
        if (!isLoopback(remote)) {
            return remote != null ? remote : "";
        }

        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null) {
            String trimmed = realIp.trim();
            if (!trimmed.isEmpty()) {
                return trimmed;
            }
        }

        String forwardedFor = request.getHeader("X-Forwarded-For");
        if (forwardedFor != null && !forwardedFor.isEmpty()) {
            String[] parts = forwardedFor.split(",");
            for (int i = parts.length - 1; i >= 0; i--) {
                String trimmed = parts[i].trim();
                if (!trimmed.isEmpty()) {
                    return trimmed;
                }
            }
        }

        return remote;
    }

    private static boolean isLoopback(String addr) {
        return "127.0.0.1".equals(addr)
                || "::1".equals(addr)
                || "0:0:0:0:0:0:0:1".equals(addr);
    }
}
