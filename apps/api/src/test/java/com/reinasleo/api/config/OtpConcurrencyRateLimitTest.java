package com.reinasleo.api.config;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class OtpConcurrencyRateLimitTest {

    private static final String METRIC = "reinasleo.rate_limit.hit";

    private MeterRegistry meters;
    private RateLimitFilter filter;

    @BeforeEach
    void setUp() {
        meters = new SimpleMeterRegistry();
        filter = new RateLimitFilter(meters, 10);
    }

    private static MockHttpServletRequest proxiedRequest(String method, String path, String clientIp) {
        var req = new MockHttpServletRequest(method, path);
        req.setRemoteAddr("127.0.0.1");
        req.addHeader("X-Real-IP", clientIp);
        return req;
    }

    @ParameterizedTest
    @CsvSource({
            "POST, /api/auth/register",
            "POST, /api/auth/link-email",
            "DELETE, /api/auth/me"
    })
    void otpEndpointLimitsToTwoConcurrentRequestsPerIpAndReleasesSlotInFinally(String method, String path)
            throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch entered = new CountDownLatch(2);
        CountDownLatch release = new CountDownLatch(1);
        FilterChain blockingChain = (req, res) -> {
            entered.countDown();
            try {
                if (!release.await(10, TimeUnit.SECONDS)) {
                    throw new AssertionError("Timed out waiting to release chain");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new ServletException(e);
            }
            ((MockHttpServletResponse) res).setStatus(204);
        };

        try {
            var res1 = new MockHttpServletResponse();
            var res2 = new MockHttpServletResponse();
            Future<?> f1 = pool.submit(() -> {
                filter.doFilter(proxiedRequest(method, path, "198.51.100.77"), res1, blockingChain);
                return null;
            });
            Future<?> f2 = pool.submit(() -> {
                filter.doFilter(proxiedRequest(method, path, "198.51.100.77"), res2, blockingChain);
                return null;
            });

            assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();

            var thirdRes = new MockHttpServletResponse();
            filter.doFilter(proxiedRequest(method, path, "198.51.100.77"), thirdRes,
                    (req, res) -> ((MockHttpServletResponse) res).setStatus(204));
            assertThat(thirdRes.getStatus()).isEqualTo(429);
            assertThat(thirdRes.getHeader("Retry-After")).isEqualTo("1");
            assertThat(thirdRes.getContentType()).isEqualTo("application/json");
            assertThat(thirdRes.getContentAsString())
                    .isEqualTo("{\"message\":\"Too many requests. Try again later.\"}");
            assertThat(meters.counter(METRIC, "bucket", "otp_concurrency").count()).isEqualTo(1.0);

            var otherIpRes = new MockHttpServletResponse();
            filter.doFilter(proxiedRequest(method, path, "198.51.100.88"), otherIpRes,
                    (req, res) -> ((MockHttpServletResponse) res).setStatus(204));
            assertThat(otherIpRes.getStatus()).isEqualTo(204);

            var nonOtpRes = new MockHttpServletResponse();
            filter.doFilter(proxiedRequest("GET", "/api/auth/me", "198.51.100.77"), nonOtpRes,
                    (req, res) -> ((MockHttpServletResponse) res).setStatus(204));
            assertThat(nonOtpRes.getStatus()).isEqualTo(204);

            release.countDown();
            f1.get(5, TimeUnit.SECONDS);
            f2.get(5, TimeUnit.SECONDS);
            assertThat(res1.getStatus()).isEqualTo(204);
            assertThat(res2.getStatus()).isEqualTo(204);

            var afterReleaseRes = new MockHttpServletResponse();
            filter.doFilter(proxiedRequest(method, path, "198.51.100.77"), afterReleaseRes,
                    (req, res) -> ((MockHttpServletResponse) res).setStatus(204));
            assertThat(afterReleaseRes.getStatus()).isEqualTo(204);
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void otpConcurrencySlotIsReleasedEvenWhenDownstreamThrows() throws Exception {
        for (int i = 0; i < 2; i++) {
            assertThatThrownBy(() -> filter.doFilter(
                    proxiedRequest("POST", "/api/auth/register", "198.51.100.91"),
                    new MockHttpServletResponse(),
                    (req, res) -> {
                        throw new ServletException("boom");
                    }))
                    .isInstanceOf(ServletException.class);
        }

        var nextRes = new MockHttpServletResponse();
        filter.doFilter(
                proxiedRequest("POST", "/api/auth/register", "198.51.100.91"),
                nextRes,
                (req, res) -> ((MockHttpServletResponse) res).setStatus(204));
        assertThat(nextRes.getStatus()).isEqualTo(204);
    }
}
