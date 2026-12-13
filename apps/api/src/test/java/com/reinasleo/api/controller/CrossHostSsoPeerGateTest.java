package com.reinasleo.api.controller;

import com.reinasleo.api.security.CrossHostSsoCrypto;
import com.reinasleo.api.security.SiteSessionClaims;
import com.reinasleo.api.service.CrossHostSsoService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.Map;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CrossHostSsoPeerGateTest {

    private static final String TEST_SECRET = "test-jwt-secret-key-minimum-32-characters-long-for-hmac";
    private static final String VALID_43 = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    private static final String VALID_TICKET = "BBBBBBBBBBBBBBBBBBBBBB." + VALID_43;

    @Autowired
    private MockMvc springMockMvc;

    @Test
    void defaultContextDisablesSsoPeerEndpointsAndKeepsStatusWorking() throws Exception {
        springMockMvc.perform(post("/api/auth/sso/exchange")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("invalid-not-even-read"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"))
                .andExpect(jsonPath("$.error").value("sso_peer_disabled"))
                .andExpect(jsonPath("$.message").value("SSO peer endpoints are disabled"));

        springMockMvc.perform(post("/api/auth/sso/inspect")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("invalid-not-even-read"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"))
                .andExpect(jsonPath("$.error").value("sso_peer_disabled"))
                .andExpect(jsonPath("$.message").value("SSO peer endpoints are disabled"));

        springMockMvc.perform(get("/api/auth/sso/status"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.recognized").value(false));
    }

    @Test
    void disabledGateDoesNotReadBodyOrInvokeService() throws Exception {
        CrossHostSsoService service = mock(CrossHostSsoService.class);
        var defaultCtorController = new CrossHostSsoController(
                new CrossHostSsoCrypto(TEST_SECRET),
                service,
                new SiteSessionClaims(TEST_SECRET));
        MockMvc defaultMvc = MockMvcBuilders.standaloneSetup(defaultCtorController).build();

        defaultMvc.perform(post("/api/auth/sso/exchange").content("{broken"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.error").value("sso_peer_disabled"));

        var explicitFalseController = new CrossHostSsoController(
                new CrossHostSsoCrypto(TEST_SECRET),
                service,
                new SiteSessionClaims(TEST_SECRET),
                false);
        MockMvc explicitMvc = MockMvcBuilders.standaloneSetup(explicitFalseController).build();

        explicitMvc.perform(post("/api/auth/sso/inspect").content("{broken"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.error").value("sso_peer_disabled"));

        verifyNoInteractions(service);
    }

    @Test
    void enabledGateAllowsExchangeAndInspect() throws Exception {
        CrossHostSsoService service = mock(CrossHostSsoService.class);
        when(service.exchange(VALID_TICKET, VALID_43, VALID_43, VALID_43))
                .thenReturn(Map.of("v", 1, "handle", VALID_TICKET));
        when(service.inspect(VALID_TICKET, VALID_43, VALID_43))
                .thenReturn(Map.of("v", 1, "subject", "u-1"));

        var controller = new CrossHostSsoController(
                new CrossHostSsoCrypto(TEST_SECRET),
                service,
                new SiteSessionClaims(TEST_SECRET),
                true);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

        mvc.perform(post("/api/auth/sso/exchange")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"code":"%s","state":"%s","verifier":"%s","nonce":"%s"}
                                """.formatted(VALID_TICKET, VALID_43, VALID_43, VALID_43)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.v").value(1));

        mvc.perform(post("/api/auth/sso/inspect")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"handle":"%s","state":"%s","nonce":"%s"}
                                """.formatted(VALID_TICKET, VALID_43, VALID_43)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subject").value("u-1"));

        verify(service).exchange(VALID_TICKET, VALID_43, VALID_43, VALID_43);
        verify(service).inspect(VALID_TICKET, VALID_43, VALID_43);
    }
}
