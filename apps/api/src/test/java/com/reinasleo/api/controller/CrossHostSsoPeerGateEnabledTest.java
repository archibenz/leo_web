package com.reinasleo.api.controller;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "app.sso.peer-endpoints-enabled=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CrossHostSsoPeerGateEnabledTest {

    @Autowired
    private MockMvc springMockMvc;

    @Test
    void enabledPropertyBypassesGateAndReachesValidation() throws Exception {
        // With gate enabled, malformed JSON is parsed by controller rather than short-circuited with 503.
        springMockMvc.perform(post("/api/auth/sso/exchange")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("bad_request"));

        springMockMvc.perform(post("/api/auth/sso/inspect")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("bad_request"));
    }
}
