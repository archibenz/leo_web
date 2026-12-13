package com.reinasleo.api.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.RevokedJwtTokenRepository;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.security.AuthCookies;
import com.reinasleo.api.security.CrossHostSsoCrypto;
import com.reinasleo.api.security.JwtService;
import com.reinasleo.api.service.RevokedJwtTokenService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = "app.cors.allowed-origins=http://localhost:3000,https://reinasleo.com")
class AuthControllerSessionRevocationTest {

    private static final String RAW_PASSWORD = "Sup3rSecret!";
    private static final AtomicInteger IP_SEQ = new AtomicInteger(10);

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private UserRepository userRepository;
    @Autowired private RevokedJwtTokenRepository revokedJwtTokenRepository;
    @Autowired private RevokedJwtTokenService revokedJwtTokenService;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtService jwtService;

    private User user;
    private String token;
    private String ip;

    @BeforeEach
    void setUp() {
        revokedJwtTokenRepository.deleteAll();
        userRepository.deleteAll();
        user = userRepository.save(new User(
                "session-revoke@example.com",
                "Alice",
                "Smith",
                passwordEncoder.encode(RAW_PASSWORD),
                LocalDate.of(1990, 1, 1),
                false,
                true
        ));
        token = jwtService.generateToken(user.getId(), user.getEmail());
        ip = "198.51.100." + IP_SEQ.incrementAndGet();
    }

    @AfterEach
    void tearDown() {
        revokedJwtTokenRepository.deleteAll();
        userRepository.deleteAll();
    }

    @Test
    void logout_withSessionCookie_revokesJwtAndSubsequentMeIsRejected() throws Exception {
        mockMvc.perform(get("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token)))
                .andExpect(status().isOk());

        var logoutResult = mockMvc.perform(post("/api/auth/logout")
                        .header("X-Real-IP", ip)
                        .header("Origin", CrossHostSsoCrypto.SITE)
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token)))
                .andExpect(status().isNoContent())
                .andReturn();

        List<String> setCookies = logoutResult.getResponse().getHeaders("Set-Cookie");
        assertThat(setCookies).anyMatch(c -> c.startsWith("rl_session=;") && c.contains("Max-Age=0"));
        assertThat(revokedJwtTokenService.isRevoked(token)).isTrue();

        mockMvc.perform(get("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token)))
                .andExpect(res -> assertThat(res.getResponse().getStatus()).isIn(401, 403));

        mockMvc.perform(get("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .header("Authorization", "Bearer " + token))
                .andExpect(res -> assertThat(res.getResponse().getStatus()).isIn(401, 403));

        // Repeat logout with already-revoked token must remain idempotent (204, never 500)
        mockMvc.perform(post("/api/auth/logout")
                        .header("X-Real-IP", ip)
                        .header("Origin", CrossHostSsoCrypto.SITE)
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token)))
                .andExpect(status().isNoContent());
    }

    @Test
    void logout_withBearerToken_revokesJwtAndSubsequentMeIsRejected() throws Exception {
        mockMvc.perform(post("/api/auth/logout")
                        .header("X-Real-IP", ip)
                        .header("Origin", CrossHostSsoCrypto.SITE)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        assertThat(revokedJwtTokenService.isRevoked(token)).isTrue();

        mockMvc.perform(get("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .header("Authorization", "Bearer " + token))
                .andExpect(res -> assertThat(res.getResponse().getStatus()).isIn(401, 403));
    }

    @Test
    void deleteMe_withSessionCookie_revokesJwtAndSubsequentMeIsRejected() throws Exception {
        String body = objectMapper.writeValueAsString(Map.of(
                "credential", RAW_PASSWORD,
                "confirmation", "DELETE"
        ));

        var deleteResult = mockMvc.perform(delete("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .header("Origin", "http://localhost:3000")
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isNoContent())
                .andReturn();

        List<String> setCookies = deleteResult.getResponse().getHeaders("Set-Cookie");
        assertThat(setCookies).anyMatch(c -> c.startsWith("rl_session=;") && c.contains("Max-Age=0"));
        assertThat(setCookies).anyMatch(c -> c.startsWith(CrossHostSsoController.FLOW + "=;") && c.contains("Max-Age=0"));
        assertThat(setCookies).anyMatch(c -> c.startsWith(CrossHostSsoController.BRIDGE + "=;") && c.contains("Max-Age=0"));
        assertThat(setCookies).anyMatch(c -> c.startsWith(CrossHostSsoController.SUPPRESS + "="));
        assertThat(revokedJwtTokenService.isRevoked(token)).isTrue();

        mockMvc.perform(get("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token)))
                .andExpect(res -> assertThat(res.getResponse().getStatus()).isIn(401, 403));
    }

    @Test
    void deleteMe_withCookieAndLowercaseInvalidBearerAndAllowedOrigin_isRejectedWithoutCookieFallback() throws Exception {
        String body = objectMapper.writeValueAsString(Map.of(
                "credential", RAW_PASSWORD,
                "confirmation", "DELETE"
        ));

        mockMvc.perform(delete("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .header("Origin", "http://localhost:3000")
                        .header("Authorization", "bearer anything")
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(res -> assertThat(res.getResponse().getStatus()).isIn(401, 403));

        mockMvc.perform(delete("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .header("Sec-Fetch-Site", "cross-site")
                        .header("Authorization", "bearer anything")
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(res -> assertThat(res.getResponse().getStatus()).isIn(401, 403));

        assertThat(userRepository.findActiveById(user.getId())).isPresent();
        assertThat(revokedJwtTokenService.isRevoked(token)).isFalse();
    }

    @Test
    void deleteMe_withCookieAndBlankBearerAndEvilOriginOrCrossSite_isRejectedWith403() throws Exception {
        String body = objectMapper.writeValueAsString(Map.of(
                "credential", RAW_PASSWORD,
                "confirmation", "DELETE"
        ));

        mockMvc.perform(delete("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .header("Origin", "https://evil.example")
                        .header("Authorization", "Bearer   ")
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/auth/me")
                        .header("X-Real-IP", ip)
                        .header("Sec-Fetch-Site", "cross-site")
                        .header("Authorization", "Bearer   ")
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("forbidden_origin"));

        assertThat(userRepository.findActiveById(user.getId())).isPresent();
    }

    @Test
    void logout_withCookieAndEvilOriginOrCrossSite_returns403WithoutRevoking() throws Exception {
        mockMvc.perform(post("/api/auth/logout")
                        .header("X-Real-IP", ip)
                        .header("Origin", "https://evil.example")
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token)))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/auth/logout")
                        .header("X-Real-IP", ip)
                        .header("Sec-Fetch-Site", "cross-site")
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("forbidden_origin"));

        assertThat(revokedJwtTokenService.isRevoked(token)).isFalse();
    }

    @Test
    void logout_withLocalhostOriginAndDuplicateSessionCookies_revokesBothAndClearsCookies() throws Exception {
        String token2 = jwtService.generateToken(user.getId(), user.getEmail());

        var logoutResult = mockMvc.perform(post("/api/auth/logout")
                        .header("X-Real-IP", ip)
                        .header("Origin", "http://localhost:3000")
                        .cookie(
                                new Cookie(AuthCookies.SESSION_COOKIE, token),
                                new Cookie(AuthCookies.SESSION_COOKIE, token2)))
                .andExpect(status().isNoContent())
                .andReturn();

        List<String> setCookies = logoutResult.getResponse().getHeaders("Set-Cookie");
        assertThat(setCookies).anyMatch(c -> c.startsWith("rl_session=;") && c.contains("Max-Age=0"));
        assertThat(setCookies).anyMatch(c -> c.startsWith(CrossHostSsoController.FLOW + "=;") && c.contains("Max-Age=0"));
        assertThat(setCookies).anyMatch(c -> c.startsWith(CrossHostSsoController.BRIDGE + "=;") && c.contains("Max-Age=0"));
        assertThat(setCookies).anyMatch(c -> c.startsWith(CrossHostSsoController.SUPPRESS + "="));
        assertThat(revokedJwtTokenService.isRevoked(token)).isTrue();
        assertThat(revokedJwtTokenService.isRevoked(token2)).isTrue();
    }

    @Test
    void logout_withBearerAndStaleSessionCookieAndNoOrigin_revokesBothAndClearsCookies() throws Exception {
        String token2 = jwtService.generateToken(user.getId(), user.getEmail());

        var logoutResult = mockMvc.perform(post("/api/auth/logout")
                        .header("X-Real-IP", ip)
                        .header("Authorization", "Bearer " + token)
                        .cookie(new Cookie(AuthCookies.SESSION_COOKIE, token2)))
                .andExpect(status().isNoContent())
                .andReturn();

        List<String> setCookies = logoutResult.getResponse().getHeaders("Set-Cookie");
        assertThat(setCookies).anyMatch(c -> c.startsWith("rl_session=;") && c.contains("Max-Age=0"));
        assertThat(setCookies).anyMatch(c -> c.startsWith(CrossHostSsoController.SUPPRESS + "="));
        assertThat(revokedJwtTokenService.isRevoked(token)).isTrue();
        assertThat(revokedJwtTokenService.isRevoked(token2)).isTrue();
    }
}
