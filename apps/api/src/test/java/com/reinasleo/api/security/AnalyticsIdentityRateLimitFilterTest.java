package com.reinasleo.api.security;

import com.reinasleo.api.model.User;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class AnalyticsIdentityRateLimitFilterTest {

    private SimpleMeterRegistry meters;
    private AnalyticsIdentityRateLimitFilter filter;

    @BeforeEach
    void setUp() {
        meters = new SimpleMeterRegistry();
        filter = new AnalyticsIdentityRateLimitFilter(meters);
        SecurityContextHolder.clearContext();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private static FilterChain okChain() {
        return (req, res) -> ((MockHttpServletResponse) res).setStatus(204);
    }

    private static MockHttpServletRequest identityRequest(String remoteAddr) {
        var req = new MockHttpServletRequest("GET", "/api/auth/analytics-session");
        req.setRemoteAddr(remoteAddr);
        return req;
    }

    @Test
    void twoIpsBehindLoopbackViaXRealIpHaveIndependentBuckets() throws Exception {
        for (int i = 0; i < 30; i++) {
            var req = identityRequest("127.0.0.1");
            req.addHeader("X-Real-IP", "198.51.100.10");
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, okChain());
            assertThat(res.getStatus()).isEqualTo(204);
        }

        var denied = identityRequest("127.0.0.1");
        denied.addHeader("X-Real-IP", "198.51.100.10");
        var deniedRes = new MockHttpServletResponse();
        filter.doFilter(denied, deniedRes, okChain());
        assertThat(deniedRes.getStatus()).isEqualTo(429);
        assertThat(deniedRes.getHeader("Retry-After")).isNotBlank();

        for (int i = 0; i < 30; i++) {
            var req = identityRequest("127.0.0.1");
            req.addHeader("X-Real-IP", "198.51.100.11");
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, okChain());
            assertThat(res.getStatus()).isEqualTo(204);
        }
    }

    @Test
    void twoIpsBehindLoopbackViaLastXForwardedForAreIndependentAndIgnoreSpoofedPrefix() throws Exception {
        for (int i = 0; i < 30; i++) {
            var req = identityRequest("::1");
            req.addHeader("X-Forwarded-For", "10.0.0." + i + ", 198.51.100.20");
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, okChain());
            assertThat(res.getStatus()).isEqualTo(204);
        }

        var blocked = identityRequest("::1");
        blocked.addHeader("X-Forwarded-For", "203.0.113.250, 198.51.100.20");
        var blockedRes = new MockHttpServletResponse();
        filter.doFilter(blocked, blockedRes, okChain());
        assertThat(blockedRes.getStatus()).isEqualTo(429);

        var other = identityRequest("::1");
        other.addHeader("X-Forwarded-For", "198.51.100.20, 198.51.100.21");
        var otherRes = new MockHttpServletResponse();
        filter.doFilter(other, otherRes, okChain());
        assertThat(otherRes.getStatus()).isEqualTo(204);
    }

    @Test
    void spoofedProxyHeadersFromNonLoopbackRemoteAddrAreIgnored() throws Exception {
        for (int i = 0; i < 30; i++) {
            var req = identityRequest("203.0.113.50");
            req.addHeader("X-Real-IP", "198.51.100." + i);
            req.addHeader("X-Forwarded-For", "198.51.100." + (i + 100));
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, okChain());
            assertThat(res.getStatus()).isEqualTo(204);
        }

        var blocked = identityRequest("203.0.113.50");
        blocked.addHeader("X-Real-IP", "198.51.100.250");
        blocked.addHeader("X-Forwarded-For", "198.51.100.251");
        var blockedRes = new MockHttpServletResponse();
        filter.doFilter(blocked, blockedRes, okChain());
        assertThat(blockedRes.getStatus()).isEqualTo(429);
    }

    @Test
    void authenticatedUserDoesNotConsumeUnauthenticatedIpBucket() throws Exception {
        var user = new User("buyer@example.com", "Buyer", null, "hash",
                LocalDate.of(1992, 3, 4), false, true);
        ReflectionTestUtils.setField(user, "id", UUID.randomUUID());
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, List.of()));

        for (int i = 0; i < 30; i++) {
            var req = identityRequest("127.0.0.1");
            req.addHeader("X-Real-IP", "198.51.100.30");
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, okChain());
            assertThat(res.getStatus()).isEqualTo(204);
        }
        var authedOver = identityRequest("127.0.0.1");
        authedOver.addHeader("X-Real-IP", "198.51.100.30");
        var authedOverRes = new MockHttpServletResponse();
        filter.doFilter(authedOver, authedOverRes, okChain());
        assertThat(authedOverRes.getStatus()).isEqualTo(429);

        SecurityContextHolder.clearContext();
        for (int i = 0; i < 30; i++) {
            var req = identityRequest("127.0.0.1");
            req.addHeader("X-Real-IP", "198.51.100.30");
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, okChain());
            assertThat(res.getStatus()).isEqualTo(204);
        }
        var unauthedOver = identityRequest("127.0.0.1");
        unauthedOver.addHeader("X-Real-IP", "198.51.100.30");
        var unauthedOverRes = new MockHttpServletResponse();
        filter.doFilter(unauthedOver, unauthedOverRes, okChain());
        assertThat(unauthedOverRes.getStatus()).isEqualTo(429);
    }

    @Test
    void percentEncodedPathDoesNotBypassAnalyticsIdentityRateLimit() throws Exception {
        for (int i = 0; i < 30; i++) {
            var req = new MockHttpServletRequest("GET", "/api/auth/%61nalytics-session");
            req.setRemoteAddr("127.0.0.1");
            req.addHeader("X-Real-IP", "198.51.100.45");
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, okChain());
            assertThat(res.getStatus()).isEqualTo(204);
        }

        var blocked = new MockHttpServletRequest("GET", "/%61pi/auth/analytics-%73ession");
        blocked.setRemoteAddr("127.0.0.1");
        blocked.addHeader("X-Real-IP", "198.51.100.45");
        var blockedRes = new MockHttpServletResponse();
        filter.doFilter(blocked, blockedRes, okChain());
        assertThat(blockedRes.getStatus()).isEqualTo(429);
        assertThat(blockedRes.getHeader("Retry-After")).isNotBlank();
    }
}
