package com.reinasleo.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.IOException;
import java.lang.reflect.Field;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class TelegramNotifierTest {

    private static final String METRIC = "reinasleo.tg.notifier.send";

    @Mock private HttpClient httpClient;
    @Mock private HttpResponse<String> response;

    private TelegramNotifier notifier;
    private MeterRegistry meterRegistry;

    @BeforeEach
    void setUp() throws Exception {
        meterRegistry = new SimpleMeterRegistry();
        notifier = new TelegramNotifier(httpClient, new ObjectMapper(),
                "https://api.test.local", meterRegistry);
        setBotToken("123:TEST_TOKEN");
    }

    private void setBotToken(String token) throws Exception {
        Field f = TelegramNotifier.class.getDeclaredField("botToken");
        f.setAccessible(true);
        f.set(notifier, token);
    }

    private double counter(String outcome) {
        return meterRegistry.counter(METRIC, "outcome", outcome).count();
    }

    @Test
    void sendDeleteChallenge_2xx_postsToTelegramAndDoesNotThrow() throws Exception {
        when(response.statusCode()).thenReturn(200);
        when(response.body()).thenReturn("{\"ok\":true,\"result\":{\"message_id\":1}}");
        doReturn(response).when(httpClient).send(any(HttpRequest.class), any());

        boolean sent = notifier.sendDeleteChallenge(123456789L, "123456");

        assertThat(sent).isTrue();
        ArgumentCaptor<HttpRequest> req = ArgumentCaptor.forClass(HttpRequest.class);
        verify(httpClient, times(1)).send(req.capture(), any());
        HttpRequest sentReq = req.getValue();
        assertThat(sentReq.uri().toString())
                .isEqualTo("https://api.test.local/bot123:TEST_TOKEN/sendMessage");
        assertThat(sentReq.method()).isEqualTo("POST");
        assertThat(sentReq.headers().firstValue("Content-Type")).contains("application/json");
        assertThat(counter("success")).isEqualTo(1.0);
    }

    @Test
    void sendDeleteChallenge_nullTelegramId_skipsHttpCall() throws Exception {
        notifier.sendDeleteChallenge(null, "123456");

        verify(httpClient, never()).send(any(), any());
        assertThat(counter("skipped")).isEqualTo(1.0);
    }

    @Test
    void sendDeleteChallenge_missingToken_skipsHttpCall() throws Exception {
        setBotToken("");

        notifier.sendDeleteChallenge(123456789L, "123456");

        verify(httpClient, never()).send(any(), any());
        assertThat(counter("skipped")).isEqualTo(1.0);
    }

    @Test
    void sendDeleteChallenge_4xx_doesNotRetryAndDoesNotThrow() throws Exception {
        when(response.statusCode()).thenReturn(400);
        when(response.body()).thenReturn("{\"ok\":false,\"description\":\"Bad Request\"}");
        doReturn(response).when(httpClient).send(any(HttpRequest.class), any());

        notifier.sendDeleteChallenge(123456789L, "123456");

        verify(httpClient, times(1)).send(any(), any());
        assertThat(counter("client_error")).isEqualTo(1.0);
    }

    @Test
    void sendDeleteChallenge_5xx_retriesUpToThreeTimes() throws Exception {
        when(response.statusCode()).thenReturn(503);
        doReturn(response).when(httpClient).send(any(HttpRequest.class), any());

        notifier.sendDeleteChallenge(123456789L, "123456");

        verify(httpClient, times(3)).send(any(), any());
        assertThat(counter("server_error")).isEqualTo(1.0);
    }

    @Test
    void sendDeleteChallenge_ioError_retriesAndSwallowsException() throws Exception {
        doThrow(new IOException("connection refused"))
                .when(httpClient).send(any(HttpRequest.class), any());

        notifier.sendDeleteChallenge(123456789L, "123456");

        verify(httpClient, times(3)).send(any(), any());
        assertThat(counter("transport_error")).isEqualTo(1.0);
    }

    @Test
    void sendDeleteChallenge_5xxThenSuccess_stopsRetrying() throws Exception {
        HttpResponse<String> fail = mock(HttpResponse.class);
        when(fail.statusCode()).thenReturn(502);
        HttpResponse<String> ok = mock(HttpResponse.class);
        when(ok.statusCode()).thenReturn(200);
        when(ok.body()).thenReturn("{\"ok\":true}");
        doReturn(fail).doReturn(ok).when(httpClient).send(any(HttpRequest.class), any());

        boolean sent = notifier.sendDeleteChallenge(123456789L, "123456");

        assertThat(sent).isTrue();
        verify(httpClient, times(2)).send(any(), any());
        assertThat(counter("success")).isEqualTo(1.0);
        assertThat(counter("server_error")).isZero();
    }

    @Test
    void sendDeleteChallenge_emptyCode_skipsHttpCall() throws Exception {
        boolean sent = notifier.sendDeleteChallenge(123456789L, "");

        assertThat(sent).isFalse();
        verify(httpClient, never()).send(any(), any());
        assertThat(counter("skipped")).isEqualTo(1.0);
    }

    @Test
    void sendBackInStock_2xxWithOkTrue_returnsTrue() throws Exception {
        when(response.statusCode()).thenReturn(200);
        when(response.body()).thenReturn("{\"ok\":true,\"result\":{\"message_id\":42}}");
        doReturn(response).when(httpClient).send(any(HttpRequest.class), any());

        boolean sent = notifier.sendBackInStock(123456789L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress");

        assertThat(sent).isTrue();
        verify(httpClient, times(1)).send(any(), any());
        assertThat(counter("success")).isEqualTo(1.0);
    }

    @Test
    void sendBackInStock_2xxWithOkFalseOrInvalidJson_returnsFalse() throws Exception {
        when(response.statusCode()).thenReturn(200);
        when(response.body()).thenReturn("{\"ok\":false,\"description\":\"blocked\"}");
        doReturn(response).when(httpClient).send(any(HttpRequest.class), any());

        assertThat(notifier.sendBackInStock(123456789L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress"))
                .isFalse();
        assertThat(counter("success")).isZero();
        assertThat(counter("server_error")).isEqualTo(1.0);

        when(response.body()).thenReturn("not-json");
        assertThat(notifier.sendBackInStock(123456789L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress"))
                .isFalse();
        assertThat(counter("success")).isZero();
    }

    @Test
    void sendBackInStock_4xx5xxIoAndSkipped_returnFalse() throws Exception {
        assertThat(notifier.sendBackInStock(null, "Silk Dress", "https://reinasleo.com/ru/product/x")).isFalse();
        assertThat(counter("skipped")).isEqualTo(1.0);

        when(response.statusCode()).thenReturn(403);
        when(response.body()).thenReturn("{\"ok\":false}");
        doReturn(response).when(httpClient).send(any(HttpRequest.class), any());
        assertThat(notifier.sendBackInStock(123456789L, "Silk Dress", "https://reinasleo.com/ru/product/x")).isFalse();
        assertThat(counter("client_error")).isEqualTo(1.0);

        when(response.statusCode()).thenReturn(500);
        assertThat(notifier.sendBackInStock(123456789L, "Silk Dress", "https://reinasleo.com/ru/product/x")).isFalse();
        assertThat(counter("server_error")).isEqualTo(1.0);

        doThrow(new IOException("timeout")).when(httpClient).send(any(HttpRequest.class), any());
        assertThat(notifier.sendBackInStock(123456789L, "Silk Dress", "https://reinasleo.com/ru/product/x")).isFalse();
        assertThat(counter("transport_error")).isEqualTo(1.0);
    }
}
