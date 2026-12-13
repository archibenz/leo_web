package com.reinasleo.api.security;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

class TelegramIdentityNoStoreFilterTest {

    private final TelegramIdentityNoStoreFilter filter = new TelegramIdentityNoStoreFilter();

    @ParameterizedTest
    @ValueSource(strings = {
            "/api/auth/analytics-session",
            "/api/auth/%61nalytics-session",
            "/%61pi/auth/me/telegram-link/status",
            "/api/bot/telegram-link/%63onfirm"
    })
    void setsNoStoreHeaderEvenWhenPathUsesPercentEncodedAscii(String uri) throws Exception {
        var req = new MockHttpServletRequest("GET", uri);
        var res = new MockHttpServletResponse();
        filter.doFilter(req, res, (r, s) -> ((MockHttpServletResponse) s).setStatus(200));
        assertThat(res.getHeader("Cache-Control")).isEqualTo("no-store");
    }
}
