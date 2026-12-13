package com.reinasleo.api.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class CookieMutationOriginFilterTest {

    private static final String EXPECTED_FORBIDDEN_BODY =
            "{\"error\":\"forbidden_origin\",\"message\":\"Cross-site mutation rejected\"}";

    private CookieMutationOriginFilter filter;
    private FilterChain chain;

    @BeforeEach
    void setUp() {
        filter = new CookieMutationOriginFilter(new String[]{
                "http://localhost:3000/",
                " https://reinasleo.com/ "
        });
        chain = mock(FilterChain.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"GET", "get", "HEAD", "OPTIONS", "TRACE"})
    void safeMethods_bypassOriginCheckEvenWithSessionCookie(String method) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest(method, "/api/me/cart");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Origin", "https://evil.example");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(200);
    }

    @Test
    void mutationWithoutAuthCookie_isAllowedWithoutOriginOrFetchSite() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/contact");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain).doFilter(req, res);
    }

    @Test
    void mutationWithBlankSessionCookie_isAllowedWithoutOriginOrFetchSite() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/contact");
        req.setCookies(new Cookie("rl_session", ""));
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain).doFilter(req, res);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Bearer some-jwt", "bearer some-jwt"})
    void mutationWithBearerHeader_bypassesCookieOriginCheck(String authHeader) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("DELETE", "/api/auth/me");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Authorization", authHeader);
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain).doFilter(req, res);
    }

    @Test
    void mutationWithNonBearerAuthAndCookie_stillChecksOrigin() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/cart");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Authorization", "Basic dXNlcjpwYXNz");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentType()).startsWith("application/json");
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://localhost:3000", "http://localhost:3000/", "https://reinasleo.com", " https://reinasleo.com/ "})
    void mutationWithAllowedOrigin_isPermitted(String origin) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/cart");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Origin", origin);
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain).doFilter(req, res);
    }

    @ParameterizedTest
    @ValueSource(strings = {"rl_session", "__Host-rl_sso"})
    void mutationWithEvilOrigin_returns403Json(String cookieName) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/cart");
        req.setCookies(new Cookie(cookieName, "cookie-value"));
        req.addHeader("Origin", "https://evil.example");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentType()).startsWith("application/json");
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @Test
    void mutationWithNullLiteralOrigin_returns403Json() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("PUT", "/api/auth/newsletter-preferences");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Origin", "null");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @ParameterizedTest
    @ValueSource(strings = {"same-origin", "Same-Origin", "none", " NONE "})
    void mutationWithoutOrigin_withSafeSecFetchSite_isPermitted(String secFetchSite) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("PATCH", "/api/me/cart/123");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Sec-Fetch-Site", secFetchSite);
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain).doFilter(req, res);
    }

    @ParameterizedTest
    @ValueSource(strings = {"cross-site", "same-site", "unknown"})
    void mutationWithoutOrigin_withUnsafeSecFetchSite_returns403Json(String secFetchSite) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("DELETE", "/api/me/favorites/123");
        req.setCookies(new Cookie("__Host-rl_sso", "sso-bridge"));
        req.addHeader("Sec-Fetch-Site", secFetchSite);
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentType()).startsWith("application/json");
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @Test
    void mutationWithoutOriginAndWithoutSecFetchSite_returns403Json() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/events");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/api/auth/sso",
            "/api/auth/sso/start",
            "/api/auth/sso/complete",
            "/api/payments/yookassa/webhook",
            "/api/bot/check-user",
            "/api/bot/%63heck-user",
            "/api/integrations/marketplace-prices"
    })
    void excludedPaths_bypassFilterEvenWithCookieAndNoHeaders(String path) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", path);
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain).doFilter(req, res);
    }

    @Test
    void logoutWithSessionCookie_enforcesOriginAndAllowsValidOrigin() throws Exception {
        MockHttpServletRequest badReq = new MockHttpServletRequest("POST", "/api/auth/logout");
        badReq.setCookies(new Cookie("rl_session", "jwt-token"));
        badReq.addHeader("Origin", "https://evil.example");
        MockHttpServletResponse badRes = new MockHttpServletResponse();

        filter.doFilter(badReq, badRes, chain);

        verify(chain, never()).doFilter(badReq, badRes);
        assertThat(badRes.getStatus()).isEqualTo(403);
        assertThat(badRes.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);

        MockHttpServletRequest goodReq = new MockHttpServletRequest("POST", "/api/auth/logout");
        goodReq.setCookies(new Cookie("rl_session", "jwt-token"));
        goodReq.addHeader("Origin", "https://reinasleo.com");
        MockHttpServletResponse goodRes = new MockHttpServletResponse();

        filter.doFilter(goodReq, goodRes, chain);

        verify(chain).doFilter(goodReq, goodRes);
    }

    @Test
    void duplicateOriginHeaders_returns403Json() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/favorites");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Origin", "https://reinasleo.com");
        req.addHeader("Origin", "https://evil.example");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @Test
    void duplicateSecFetchSiteHeaders_returns403Json() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/favorites");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Sec-Fetch-Site", "same-origin");
        req.addHeader("Sec-Fetch-Site", "cross-site");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @Test
    void blankOriginHeader_doesNotFallbackToSecFetchSite_returns403Json() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/favorites");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Origin", "");
        req.addHeader("Sec-Fetch-Site", "same-origin");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @Test
    void blankBearerHeaderWithCookieAndEvilOrigin_returns403Json() throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/me/favorites");
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        req.addHeader("Authorization", "Bearer   ");
        req.addHeader("Origin", "https://evil.example");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/bot-evil", "/api/auth/sso-evil", "/api/integrations-evil"})
    void lookalikePaths_areNotExcludedAndRequireOrigin(String path) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", path);
        req.setCookies(new Cookie("rl_session", "jwt-token"));
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, chain);

        verify(chain, never()).doFilter(req, res);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).isEqualTo(EXPECTED_FORBIDDEN_BODY);
    }
}
