package com.reinasleo.api.security;

import com.reinasleo.api.controller.CrossHostSsoController;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Defence-in-depth CSRF protection for cookie-authenticated mutations.
 *
 * <p>Requires either an allowed {@code Origin} header (matching {@code app.cors.allowed-origins})
 * or a safe {@code Sec-Fetch-Site} header ({@code same-origin} or {@code none}) whenever an
 * unsafe HTTP method carries {@code rl_session} or {@code __Host-rl_sso} without an
 * {@code Authorization: Bearer} token.
 */
@Component
public class CookieMutationOriginFilter extends OncePerRequestFilter {

    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS", "TRACE");
    private static final String FORBIDDEN_BODY =
            "{\"error\":\"forbidden_origin\",\"message\":\"Cross-site mutation rejected\"}";

    private final Set<String> allowedOrigins;

    @Autowired
    public CookieMutationOriginFilter(@Value("${app.cors.allowed-origins}") String[] allowedOrigins) {
        this.allowedOrigins = normalizeAllowedOrigins(allowedOrigins);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String method = request.getMethod();
        if (method == null || SAFE_METHODS.contains(method.toUpperCase(Locale.ROOT))) {
            filterChain.doFilter(request, response);
            return;
        }

        String path = RequestPaths.normalizedPath(request);
        if (isExcludedPath(path)) {
            filterChain.doFilter(request, response);
            return;
        }

        if (!hasAuthCookie(request) || hasBearerToken(request)) {
            filterChain.doFilter(request, response);
            return;
        }

        String origin = readSingleHeader(request, "Origin");
        if (origin != null) {
            if (MULTIPLE_OR_BLANK_SENTINEL.equals(origin)) {
                rejectForbiddenOrigin(response);
                return;
            }
            String normalizedOrigin = normalizeOrigin(origin);
            if (allowedOrigins.contains(normalizedOrigin)) {
                filterChain.doFilter(request, response);
                return;
            }
            rejectForbiddenOrigin(response);
            return;
        }

        String secFetchSite = readSingleHeader(request, "Sec-Fetch-Site");
        if (secFetchSite != null) {
            String normalizedFetchSite = secFetchSite.trim().toLowerCase(Locale.ROOT);
            if ("same-origin".equals(normalizedFetchSite) || "none".equals(normalizedFetchSite)) {
                filterChain.doFilter(request, response);
                return;
            }
        }

        rejectForbiddenOrigin(response);
    }

    private static boolean isExcludedPath(String path) {
        return "/api/auth/sso".equals(path)
                || path.startsWith("/api/auth/sso/")
                || "/api/payments/yookassa/webhook".equals(path)
                || "/api/bot".equals(path)
                || path.startsWith("/api/bot/")
                || "/api/integrations".equals(path)
                || path.startsWith("/api/integrations/");
    }

    private static boolean hasAuthCookie(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return false;
        }
        for (Cookie cookie : cookies) {
            String name = cookie.getName();
            if ((AuthCookies.SESSION_COOKIE.equals(name) || CrossHostSsoController.BRIDGE.equals(name))
                    && cookie.getValue() != null
                    && !cookie.getValue().isBlank()) {
                return true;
            }
        }
        return false;
    }

    private static final String MULTIPLE_OR_BLANK_SENTINEL = "\0";

    private static String readSingleHeader(HttpServletRequest request, String name) {
        java.util.Enumeration<String> values = request.getHeaders(name);
        if (values == null) {
            String single = request.getHeader(name);
            if (single == null) {
                return null;
            }
            return single.isBlank() ? MULTIPLE_OR_BLANK_SENTINEL : single;
        }
        if (!values.hasMoreElements()) {
            return null;
        }
        String first = values.nextElement();
        if (values.hasMoreElements() || first == null || first.isBlank()) {
            return MULTIPLE_OR_BLANK_SENTINEL;
        }
        return first;
    }

    private static boolean hasBearerToken(HttpServletRequest request) {
        return AuthCookies.extractBearerToken(request.getHeader("Authorization")) != null;
    }

    private static Set<String> normalizeAllowedOrigins(String[] rawOrigins) {
        if (rawOrigins == null || rawOrigins.length == 0) {
            return Set.of();
        }
        Set<String> normalized = new HashSet<>();
        for (String origin : rawOrigins) {
            String clean = normalizeOrigin(origin);
            if (!clean.isEmpty()) {
                normalized.add(clean);
            }
        }
        return Collections.unmodifiableSet(normalized);
    }

    private static String normalizeOrigin(String origin) {
        if (origin == null) {
            return "";
        }
        String trimmed = origin.trim();
        int end = trimmed.length();
        while (end > 0 && trimmed.charAt(end - 1) == '/') {
            end--;
        }
        return end == trimmed.length() ? trimmed : trimmed.substring(0, end);
    }

    private static void rejectForbiddenOrigin(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        response.setContentType("application/json");
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write(FORBIDDEN_BODY);
    }
}
