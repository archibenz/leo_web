package com.reinasleo.api.controller;

import com.reinasleo.api.service.ContactService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ContactControllerTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ContactService contactService;

    @Test
    void validSubmission_returns200AndSavesMessage() throws Exception {
        int before = contactService.list().size();
        String body = """
                {"name":"Alice","email":"alice@example.com","message":"Hello REINASLEO"}
                """;

        mockMvc.perform(post("/api/contact")
                        .header("X-Real-IP", "198.51.100.10")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.status").value("received"))
                .andExpect(jsonPath("$.id").exists())
                .andExpect(jsonPath("$.receivedAt").exists());

        assertThat(contactService.list()).hasSize(before + 1);
    }

    @Test
    void oversizedContentLength_returns413() throws Exception {
        int before = contactService.list().size();
        String hugeMessage = "a".repeat(ContactController.MAX_BODY_BYTES + 100);
        String body = "{\"name\":\"Alice\",\"email\":\"alice@example.com\",\"message\":\"" + hugeMessage + "\"}";

        mockMvc.perform(post("/api/contact")
                        .header("X-Real-IP", "198.51.100.11")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isPayloadTooLarge());

        assertThat(contactService.list()).hasSize(before);
    }

    @Test
    void chunkedOversizedBodyWithoutContentLength_returns413() throws Exception {
        int before = contactService.list().size();
        String hugeMessage = "a".repeat(ContactController.MAX_BODY_BYTES + 100);
        byte[] bytes = ("{\"name\":\"Alice\",\"email\":\"alice@example.com\",\"message\":\"" + hugeMessage + "\"}")
                .getBytes(StandardCharsets.UTF_8);

        mockMvc.perform(post("/api/contact")
                        .contentType(MediaType.APPLICATION_JSON)
                        .with(req -> {
                            MockHttpServletRequest wrapped = new MockHttpServletRequest("POST", "/api/contact") {
                                @Override public int getContentLength() { return -1; }
                                @Override public long getContentLengthLong() { return -1L; }
                            };
                            wrapped.setContentType("application/json");
                            wrapped.addHeader("X-Real-IP", "198.51.100.12");
                            wrapped.setContent(bytes);
                            return wrapped;
                        }))
                .andExpect(status().isPayloadTooLarge());

        assertThat(contactService.list()).hasSize(before);
    }

    @Test
    void malformedJsonAndNullBody_return400() throws Exception {
        mockMvc.perform(post("/api/contact")
                        .header("X-Real-IP", "198.51.100.13")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{broken-json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("malformed_body"));

        mockMvc.perform(post("/api/contact")
                        .header("X-Real-IP", "198.51.100.14")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("null"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("malformed_body"));
    }

    @Test
    void invalidFields_return400WithValidationErrors() throws Exception {
        mockMvc.perform(post("/api/contact")
                        .header("X-Real-IP", "198.51.100.15")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"\",\"email\":\"not-an-email\",\"message\":\"hi\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Validation failed"))
                .andExpect(jsonPath("$.errors").isArray());
    }
}
