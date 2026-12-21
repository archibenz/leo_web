package com.reinasleo.api.controller;

import com.reinasleo.api.service.PaymentWebhookService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class YooKassaWebhookDisabledControllerTest {

    @Autowired private MockMvc mockMvc;
    @MockitoBean private PaymentWebhookService webhookService;

    @Test
    void webhook_whenCheckoutDisabled_returns503WithoutDelegating() throws Exception {
        mockMvc.perform(post("/api/payments/yookassa/webhook")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "type": "notification",
                                  "event": "payment.succeeded",
                                  "object": {"id": "yk-1"}
                                }
                                """))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error").value("checkout_disabled"));

        verifyNoInteractions(webhookService);
    }
}
