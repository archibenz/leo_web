package com.reinasleo.api.service;

import com.reinasleo.api.model.TelegramDeleteChallenge;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.orm.ObjectOptimisticLockingFailureException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.matches;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DeleteChallengeServiceTest {

    private static final long TG = 123456789L;

    @Mock private TelegramDeleteChallengeRepository repository;
    @Mock private VerificationCodeRepository verificationCodeRepository;
    @Mock private TelegramNotifier telegramNotifier;

    private DeleteChallengeService service;
    private MeterRegistry meterRegistry;

    @BeforeEach
    void setUp() {
        meterRegistry = new SimpleMeterRegistry();
        OtpAttemptRecorder recorder = new OtpAttemptRecorder(verificationCodeRepository, repository);
        service = new DeleteChallengeService(repository, telegramNotifier, recorder, meterRegistry);
    }

    @Test
    void issueChallenge_savesRowAndIncrementsIssuedCounter() {
        when(repository.findByTelegramId(TG)).thenReturn(Optional.empty());
        when(repository.save(any(TelegramDeleteChallenge.class)))
                .thenAnswer(inv -> inv.getArgument(0));
        when(telegramNotifier.sendDeleteChallenge(eq(TG), any())).thenReturn(true);

        service.issueChallenge(TG);

        verify(repository).save(any(TelegramDeleteChallenge.class));
        verify(telegramNotifier).sendDeleteChallenge(eq(TG), matches("\\d{6}"));
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.issued").count())
                .isEqualTo(1.0);
    }

    @Test
    void issueChallenge_whenDeliveryReturnsFalse_compensatesAndDoesNotIncrementIssuedCounter() {
        java.util.concurrent.atomic.AtomicReference<TelegramDeleteChallenge> stored =
                new java.util.concurrent.atomic.AtomicReference<>();
        when(repository.findByTelegramId(TG)).thenAnswer(inv -> Optional.ofNullable(stored.get()));
        when(repository.save(any(TelegramDeleteChallenge.class))).thenAnswer(inv -> {
            TelegramDeleteChallenge ch = inv.getArgument(0);
            stored.set(ch);
            return ch;
        });
        when(telegramNotifier.sendDeleteChallenge(eq(TG), any())).thenReturn(false);

        service.issueChallenge(TG);

        verify(repository).delete(stored.get());
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.issued").count()).isZero();
    }

    @Test
    void issueChallenge_whenNotifierThrows_compensatesAndRethrows() {
        java.util.concurrent.atomic.AtomicReference<TelegramDeleteChallenge> stored =
                new java.util.concurrent.atomic.AtomicReference<>();
        when(repository.findByTelegramId(TG)).thenAnswer(inv -> Optional.ofNullable(stored.get()));
        when(repository.save(any(TelegramDeleteChallenge.class))).thenAnswer(inv -> {
            TelegramDeleteChallenge ch = inv.getArgument(0);
            stored.set(ch);
            return ch;
        });
        when(telegramNotifier.sendDeleteChallenge(eq(TG), any()))
                .thenThrow(new IllegalStateException("telegram client error"));

        assertThatThrownBy(() -> service.issueChallenge(TG))
                .isInstanceOf(IllegalStateException.class);

        verify(repository).delete(stored.get());
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.issued").count()).isZero();
    }

    @Test
    void consumeCode_validCode_deletesRowAndIncrementsConsumedCounter() {
        String plain = "654321";
        TelegramDeleteChallenge ch = newChallenge(plain, Instant.now().plus(5, ChronoUnit.MINUTES));
        when(repository.findByTelegramId(TG)).thenReturn(Optional.of(ch));

        boolean ok = service.consumeCode(TG, plain);

        assertThat(ok).isTrue();
        verify(repository).delete(ch);
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.consumed").count())
                .isEqualTo(1.0);
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.failed", "reason", "wrong_code").count())
                .isZero();
    }

    @Test
    void consumeCode_wrongCode_incrementsFailedCounter() {
        TelegramDeleteChallenge ch = newChallenge("123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(repository.findByTelegramId(TG)).thenReturn(Optional.of(ch));
        when(repository.saveAndFlush(any(TelegramDeleteChallenge.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        boolean ok = service.consumeCode(TG, "000000");

        assertThat(ok).isFalse();
        assertThat(ch.getFailedAttempts()).isEqualTo(1);
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.failed", "reason", "wrong_code").count())
                .isEqualTo(1.0);
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.locked").count()).isZero();
    }

    @Test
    void consumeCode_atMaxAttempts_incrementsLockedCounter() {
        TelegramDeleteChallenge ch = newChallenge("123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        setFailedAttempts(ch, 4);
        when(repository.findByTelegramId(TG)).thenReturn(Optional.of(ch));
        when(repository.saveAndFlush(any(TelegramDeleteChallenge.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        boolean ok = service.consumeCode(TG, "000000");

        assertThat(ok).isFalse();
        assertThat(ch.getFailedAttempts()).isEqualTo(5);
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.locked").count())
                .isEqualTo(1.0);
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.failed", "reason", "wrong_code").count())
                .isZero();
    }

    @Test
    void consumeCode_onOptimisticLockFailure_returnsFalseWithoutBubbling() {
        TelegramDeleteChallenge ch = newChallenge("123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(repository.findByTelegramId(TG)).thenReturn(Optional.of(ch));
        when(repository.saveAndFlush(any(TelegramDeleteChallenge.class)))
                .thenThrow(new ObjectOptimisticLockingFailureException(
                        TelegramDeleteChallenge.class, TG));

        boolean ok = service.consumeCode(TG, "000000");

        assertThat(ok).isFalse();
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.failed", "reason", "wrong_code").count())
                .isZero();
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.locked").count()).isZero();
    }

    @Test
    void consumeCode_noStoredChallenge_returnsFalseAndDoesNotIncrementFailed() {
        when(repository.findByTelegramId(TG)).thenReturn(Optional.empty());

        boolean ok = service.consumeCode(TG, "000000");

        assertThat(ok).isFalse();
        verify(repository, never()).saveAndFlush(any());
        assertThat(meterRegistry.counter("reinasleo.delete_challenge.failed", "reason", "wrong_code").count())
                .isZero();
    }

    @Test
    void consumeCode_expiredChallenge_returnsFalseWithoutIncrementingAttempts() {
        TelegramDeleteChallenge ch = newChallenge("123456", Instant.now().minus(1, ChronoUnit.MINUTES));
        when(repository.findByTelegramId(TG)).thenReturn(Optional.of(ch));

        boolean ok = service.consumeCode(TG, "123456");

        assertThat(ok).isFalse();
        assertThat(ch.getFailedAttempts()).isZero();
        verify(repository, never()).saveAndFlush(any());
    }

    private static TelegramDeleteChallenge newChallenge(String plainCode, Instant expiresAt) {
        return new TelegramDeleteChallenge(TG, sha256Hex(plainCode), expiresAt);
    }

    private static void setFailedAttempts(TelegramDeleteChallenge ch, int value) {
        try {
            var f = TelegramDeleteChallenge.class.getDeclaredField("failedAttempts");
            f.setAccessible(true);
            f.setInt(ch, value);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String sha256Hex(String plain) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(plain.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
