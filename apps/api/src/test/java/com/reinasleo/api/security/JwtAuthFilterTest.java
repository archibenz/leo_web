package com.reinasleo.api.security;

import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.service.CrossHostSsoService;
import com.reinasleo.api.service.RevokedJwtTokenService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class JwtAuthFilterTest {

    private static final String SECRET = "test-jwt-secret-key-minimum-32-characters-long-for-hmac";

    @Mock private UserRepository userRepository;
    @Mock private CrossHostSsoService bridge;
    @Mock private RevokedJwtTokenService revokedJwtTokenService;

    private JwtService jwtService;
    private JwtAuthFilter filter;

    @BeforeEach
    void setUp() {
        SecurityContextHolder.clearContext();
        jwtService = new JwtService(SECRET, 86_400_000L);
        filter = new JwtAuthFilter(jwtService, userRepository, bridge, revokedJwtTokenService);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private static User activeUser(UUID id) {
        User u = new User("user@example.com", "Alice", null, "hash",
                LocalDate.of(1990, 1, 1), false, true);
        try {
            var f = User.class.getDeclaredField("id");
            f.setAccessible(true);
            f.set(u, id);
        } catch (Exception ignored) {}
        return u;
    }

    @Test
    void unrevokedCookieToken_authenticatesUserAndSetsNativeSelected() throws Exception {
        UUID userId = UUID.randomUUID();
        String token = jwtService.generateToken(userId, "user@example.com");
        User user = activeUser(userId);
        when(revokedJwtTokenService.isRevoked(token)).thenReturn(false);
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(user));

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/auth/me");
        req.setCookies(new Cookie(AuthCookies.SESSION_COOKIE, token));
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filter.doFilter(req, res, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNotNull();
        assertThat(SecurityContextHolder.getContext().getAuthentication().getPrincipal()).isEqualTo(user);
        assertThat(req.getAttribute("sso_native_selected")).isEqualTo(Boolean.TRUE);
        verify(chain).doFilter(req, res);
    }

    @Test
    void revokedCookieToken_leavesAnonymousAndDoesNotSelectNativeOrFallBackToBridge() throws Exception {
        UUID userId = UUID.randomUUID();
        String token = jwtService.generateToken(userId, "user@example.com");
        when(revokedJwtTokenService.isRevoked(token)).thenReturn(true);

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/auth/me");
        req.setCookies(
                new Cookie(AuthCookies.SESSION_COOKIE, token),
                new Cookie("__Host-rl_sso", "bridge-cookie"));
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filter.doFilter(req, res, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        assertThat(req.getAttribute("sso_native_selected")).isNull();
        verify(userRepository, never()).findActiveById(any());
        verifyNoInteractions(bridge);
        verify(chain).doFilter(req, res);
    }

    @Test
    void legacyThreeArgConstructor_allowsTokenWithoutRevocationService() throws Exception {
        JwtAuthFilter legacyFilter = new JwtAuthFilter(jwtService, userRepository, bridge);
        UUID userId = UUID.randomUUID();
        String token = jwtService.generateToken(userId, "user@example.com");
        User user = activeUser(userId);
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(user));

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/auth/me");
        req.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        legacyFilter.doFilter(req, res, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNotNull();
        verify(chain).doFilter(req, res);
    }

    @Test
    void lowercaseBearerToken_authenticatesUser() throws Exception {
        UUID userId = UUID.randomUUID();
        String token = jwtService.generateToken(userId, "user@example.com");
        User user = activeUser(userId);
        when(revokedJwtTokenService.isRevoked(token)).thenReturn(false);
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(user));

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/auth/me");
        req.addHeader("Authorization", "bearer " + token);
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filter.doFilter(req, res, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNotNull();
        assertThat(SecurityContextHolder.getContext().getAuthentication().getPrincipal()).isEqualTo(user);
        verify(chain).doFilter(req, res);
    }

    @Test
    void lowercaseInvalidBearerWithValidCookieAndBridge_leavesAnonymousWithoutCookieFallback() throws Exception {
        UUID userId = UUID.randomUUID();
        String validCookieToken = jwtService.generateToken(userId, "user@example.com");

        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/favorites");
        req.addHeader("Authorization", "bearer anything");
        req.setCookies(
                new Cookie(AuthCookies.SESSION_COOKIE, validCookieToken),
                new Cookie("__Host-rl_sso", "bridge-cookie"));
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filter.doFilter(req, res, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        verify(userRepository, never()).findActiveById(any());
        verifyNoInteractions(bridge);
        verify(chain).doFilter(req, res);
    }

    @Test
    void blankBearerWithValidCookieAndBridge_leavesAnonymousWithoutCookieFallback() throws Exception {
        UUID userId = UUID.randomUUID();
        String validCookieToken = jwtService.generateToken(userId, "user@example.com");

        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/favorites");
        req.addHeader("Authorization", "Bearer   ");
        req.setCookies(
                new Cookie(AuthCookies.SESSION_COOKIE, validCookieToken),
                new Cookie("__Host-rl_sso", "bridge-cookie"));
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filter.doFilter(req, res, chain);

        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        verify(userRepository, never()).findActiveById(any());
        verifyNoInteractions(bridge);
        verify(chain).doFilter(req, res);
    }
}
