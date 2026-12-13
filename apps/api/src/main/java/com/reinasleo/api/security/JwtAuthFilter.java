package com.reinasleo.api.security;

import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.service.RevokedJwtTokenService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private static final String BEARER_PREFIX = "Bearer ";

    private final JwtService jwtService;
    private final UserRepository userRepository;
    private final com.reinasleo.api.service.CrossHostSsoService bridge;
    private final RevokedJwtTokenService revokedJwtTokenService;

    @Autowired
    public JwtAuthFilter(JwtService jwtService, UserRepository userRepository,
                         com.reinasleo.api.service.CrossHostSsoService bridge,
                         RevokedJwtTokenService revokedJwtTokenService) {
        this.jwtService = jwtService;
        this.userRepository = userRepository;
        this.bridge = bridge;
        this.revokedJwtTokenService = revokedJwtTokenService;
    }

    public JwtAuthFilter(JwtService jwtService, UserRepository userRepository,
                         com.reinasleo.api.service.CrossHostSsoService bridge) {
        this(jwtService, userRepository, bridge, null);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {

        String token = extractToken(request);
        if (token != null && jwtService.isValid(token)) {
            if (revokedJwtTokenService == null || !revokedJwtTokenService.isRevoked(token)) {
                request.setAttribute("sso_native_selected", Boolean.TRUE);
                UUID userId = jwtService.extractUserId(token);
                userRepository.findActiveById(userId)
                        .ifPresent(user -> {
                            Collection<GrantedAuthority> authorities = "admin".equals(user.getRole())
                                    ? List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))
                                    : List.of();
                            var auth = new UsernamePasswordAuthenticationToken(
                                    user, null, authorities);
                            SecurityContextHolder.getContext().setAuthentication(auth);
                        });
            }
        } else if (request.getHeader("Authorization") == null) {
                try {
                    String raw = com.reinasleo.api.controller.CrossHostSsoController.readCookie(request, com.reinasleo.api.controller.CrossHostSsoController.BRIDGE);
                    if (raw != null) {
                    bridge.user(raw, com.reinasleo.api.controller.CrossHostSsoController.readCookie(request,com.reinasleo.api.controller.CrossHostSsoController.SUPPRESS)).ifPresent(user -> {
                        Collection<GrantedAuthority> authorities = "admin".equals(user.getRole())
                                ? List.of(new SimpleGrantedAuthority("ROLE_ADMIN")) : List.of();
                        SecurityContextHolder.getContext().setAuthentication(
                                new UsernamePasswordAuthenticationToken(user, null, authorities));
                    });
                    }
                } catch (IllegalArgumentException ignored) {
                    // Invalid/expired bridge is anonymous; never a native identity fallback.
                } catch (org.springframework.web.server.ResponseStatusException unavailable) {
                    if (unavailable.getStatusCode().value() == 503 && request.getRequestURI().startsWith("/api/auth/me")) {
                        response.setStatus(503);response.setHeader("Cache-Control", "no-store");
                        response.setContentType("application/json");response.getWriter().write("{\"message\":\"sso_unavailable\"}");return;
                    }
                }
        }

        filterChain.doFilter(request, response);
    }

    private static String extractToken(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith(BEARER_PREFIX)) {
            String value = header.substring(BEARER_PREFIX.length()).trim();
            if (!value.isEmpty()) return value;
        }
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (Cookie c : cookies) {
                if (AuthCookies.SESSION_COOKIE.equals(c.getName())) {
                    String value = c.getValue();
                    if (value != null && !value.isEmpty()) return value;
                }
            }
        }
        return null;
    }
}
