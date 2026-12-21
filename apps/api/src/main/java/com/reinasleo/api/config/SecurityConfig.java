package com.reinasleo.api.config;

import com.reinasleo.api.security.CookieMutationOriginFilter;
import com.reinasleo.api.security.JwtAuthFilter;
import com.reinasleo.api.security.MetricsAuthFilter;
import com.reinasleo.api.security.AnalyticsIdentityRateLimitFilter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpMethod;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Value("${app.cors.allowed-origins}")
    private String[] allowedOrigins;

    private final JwtAuthFilter jwtAuthFilter;
    private final MetricsAuthFilter metricsAuthFilter;
    private final CookieMutationOriginFilter cookieMutationOriginFilter;

    public SecurityConfig(JwtAuthFilter jwtAuthFilter, MetricsAuthFilter metricsAuthFilter,
                          CookieMutationOriginFilter cookieMutationOriginFilter) {
        this.jwtAuthFilter = jwtAuthFilter;
        this.metricsAuthFilter = metricsAuthFilter;
        this.cookieMutationOriginFilter = cookieMutationOriginFilter;
    }

    @PostConstruct
    void validateCorsOrigins() {
        if (allowedOrigins == null || allowedOrigins.length == 0
                || Arrays.stream(allowedOrigins).allMatch(s -> s == null || s.isBlank())) {
            throw new IllegalStateException(
                    "CORS_ORIGIN env var is required — refusing to start. "
                            + "Set it to a comma-separated list of allowed origins (no default).");
        }
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, MeterRegistry meters) throws Exception {
        http
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .csrf(csrf -> csrf.disable())
                .httpBasic(basic -> basic.disable())
                .formLogin(form -> form.disable())
                .logout(logout -> logout.disable())
                .headers(headers -> {
                    headers.frameOptions(frame -> frame.deny());
                    headers.contentTypeOptions(content -> {});
                    headers.cacheControl(cache -> cache.disable());
                    headers.referrerPolicy(referrer -> referrer.policy(
                        org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN));
                    headers.permissionsPolicy(permissions -> permissions.policy(
                        "camera=(), microphone=(), geolocation=()"));
                    // Defence-in-depth: nginx / Cloudflare usually inject HSTS, but emitting
                    // it here too keeps the guarantee if the proxy is bypassed. 63072000s = 2y.
                    headers.httpStrictTransportSecurity(hsts -> hsts
                        .includeSubDomains(true)
                        .maxAgeInSeconds(63072000));
                })
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // Static and infra
                        .requestMatchers("/error").permitAll()
                        .requestMatchers("/uploads/**").permitAll()
                        .requestMatchers("/actuator/health").permitAll()
                        .requestMatchers("/actuator/prometheus").hasAnyAuthority("ROLE_ADMIN", "ROLE_METRICS")
                        .requestMatchers("/actuator/**").hasAuthority("ROLE_ADMIN")
                        // Public read APIs
                        .requestMatchers("/api/health").permitAll()
                        .requestMatchers("/api/lookbook", "/api/lookbook/**").permitAll()
                        .requestMatchers("/api/catalog/**").permitAll()
                        // Соцсети сайта для подвала и контактов — только чтение.
                        // Пишет администратор через /api/admin/site/socials.
                        .requestMatchers(HttpMethod.GET, "/api/site/socials").permitAll()
                        // «Тексты сайта» — правки подписей витрины, только чтение.
                        .requestMatchers(HttpMethod.GET, "/api/site/texts").permitAll()
                        .requestMatchers("/api/care-guides", "/api/care-guides/**").permitAll()
                        // Public POST APIs (rate-limited or secret-protected at controller layer)
                        .requestMatchers("/api/contact").permitAll()
                        // Guest checkout: аноним разрешён, лимитируется в RateLimitFilter,
                        // feature-flag CHECKOUT_ENABLED проверяется в CheckoutService (503).
                        .requestMatchers("/api/checkout").permitAll()
                        // Приём событий сайта: sendBeacon с витрины не умеет слать
                        // Authorization, так что ручка обязана быть anonymous-friendly;
                        // залогиненный визитёр всё равно опознаётся по JwtAuthFilter
                        // (Bearer ИЛИ rl_session cookie) в SiteEventController.
                        // Лимитируется в RateLimitFilter.
                        .requestMatchers("/api/events").permitAll()
                        // Ошибки веба → аналитика (ClientErrorController): sendBeacon без входа, лимит внутри ручки.
                        .requestMatchers(HttpMethod.POST, "/api/client-errors").permitAll()
                        // YooKassa webhook: без auth — тело не trusted, статус
                        // перепроверяется verify-by-fetch в PaymentWebhookService.
                        .requestMatchers("/api/payments/yookassa/webhook").permitAll()
                        // Authenticated /api/auth/* endpoints — must be listed BEFORE the
                        // public /api/auth/** matcher (Spring picks first match). These
                        // controllers read @AuthenticationPrincipal User and assume non-null;
                        // routing anonymous probes here through permitAll caused NPE → 500.
                        .requestMatchers(
                                "/api/auth/me",
                                "/api/auth/me/**",
                                "/api/auth/analytics-session",
                                "/api/auth/link-email",
                                "/api/auth/newsletter-preferences"
                        ).authenticated()
                        .requestMatchers("/api/auth/**").permitAll()
                        // /api/bot/admin/** is technically covered by /api/bot/** below;
                        // listed explicitly so the next reader sees that bot admin endpoints
                        // exist and rely on the controller-side X-Bot-Secret check.
                        .requestMatchers("/api/bot/admin/**").permitAll()
                        .requestMatchers("/api/bot/**").permitAll()
                        // Приём цен от базы аналитики: тот же приём, что у бота —
                        // permitAll на уровне Spring Security, реальная проверка
                        // X-Pricing-Secret живёт в MarketplacePriceIntakeController.
                        .requestMatchers("/api/integrations/marketplace-prices").permitAll()
                        // Authenticated APIs (JWT)
                        .requestMatchers("/api/me/**").authenticated()
                        .requestMatchers("/api/admin/**").hasAuthority("ROLE_ADMIN")
                        // Catch-all
                        .anyRequest().denyAll()
                )
                .addFilterBefore(metricsAuthFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(cookieMutationOriginFilter, JwtAuthFilter.class)
                .addFilterAfter(new AnalyticsIdentityRateLimitFilter(meters), JwtAuthFilter.class);
        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(Arrays.asList(allowedOrigins));
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of(
            "Authorization", "Content-Type", "X-Bot-Secret", "Accept", "Origin", "Idempotency-Key"
        ));
        // We now ship the rl_session cookie (HttpOnly + Secure + SameSite=Lax)
        // alongside the legacy Authorization: Bearer header. The browser will
        // only send credentials cross-origin when this is true AND
        // Access-Control-Allow-Origin is a specific origin (never '*'), which
        // is enforced by setAllowedOrigins on a strict whitelist above.
        // SameSite=Lax already protects against CSRF on mutating endpoints.
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", configuration);
        // Also register CORS for /uploads/** because the static ResourceHttpRequestHandler
        // serves images from there. In production everything is same-origin via nginx,
        // but in local dev the web app on :3000 fetches from the API on :8080.
        source.registerCorsConfiguration("/uploads/**", configuration);
        return source;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
