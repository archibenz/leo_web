package com.reinasleo.api.service;

import com.reinasleo.api.exception.EmailDeliveryException;
import com.reinasleo.api.exception.InvalidVerificationCodeException;
import com.reinasleo.api.model.VerificationCode;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.orm.ObjectOptimisticLockingFailureException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class VerificationServiceTest {

    @Mock private VerificationCodeRepository codeRepository;
    @Mock private TelegramDeleteChallengeRepository deleteChallengeRepository;
    @Mock private EmailService emailService;

    private VerificationService verificationService;
    private MeterRegistry meterRegistry;

    @BeforeEach
    void setUp() {
        meterRegistry = new SimpleMeterRegistry();
        OtpAttemptRecorder recorder = new OtpAttemptRecorder(codeRepository, deleteChallengeRepository);
        verificationService = new VerificationService(codeRepository, emailService, recorder, meterRegistry);
    }

    @Test
    void sendCode_invalidatesOldPendingCodesBeforeIssuingNew() {
        when(codeRepository.save(any(VerificationCode.class))).thenAnswer(inv -> inv.getArgument(0));
        when(emailService.sendVerificationCode(any(), any())).thenReturn(true);

        verificationService.sendCode("User@Example.COM");

        verify(codeRepository).markAllUnusedAsUsedForEmail("user@example.com");

        ArgumentCaptor<VerificationCode> captor = ArgumentCaptor.forClass(VerificationCode.class);
        verify(codeRepository).save(captor.capture());
        VerificationCode saved = captor.getValue();
        assertThat(saved.getEmail()).isEqualTo("user@example.com");
        assertThat(saved.getCodeHash()).hasSize(64).matches("[0-9a-f]{64}");
        assertThat(saved.getExpiresAt()).isAfter(Instant.now());
        assertThat(saved.getFailedAttempts()).isZero();

        ArgumentCaptor<String> plainCode = ArgumentCaptor.forClass(String.class);
        verify(emailService).sendVerificationCode(eq("user@example.com"), plainCode.capture());
        assertThat(plainCode.getValue()).hasSize(6).matches("\\d{6}");
        assertThat(saved.getCodeHash()).isEqualTo(sha256Hex(plainCode.getValue()));
    }

    @Test
    void verifyCode_withValidCode_marksUsed() {
        String plain = "123456";
        VerificationCode vc = newCode("test@example.com", plain, Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        verificationService.verifyCode("test@example.com", plain);

        assertThat(vc.isUsed()).isTrue();
        assertThat(vc.getFailedAttempts()).isZero();
        verify(codeRepository).save(vc);
    }

    @Test
    void verifyCode_withNoPendingCode_throws() {
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.empty());

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                .isInstanceOf(InvalidVerificationCodeException.class);

        verify(codeRepository, never()).save(any());
        verify(codeRepository, never()).saveAndFlush(any());
    }

    @Test
    void verifyCode_withExpiredCode_throwsWithoutIncrementingAttempts() {
        String plain = "123456";
        VerificationCode vc = newCode("test@example.com", plain, Instant.now().minus(1, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", plain))
                .isInstanceOf(InvalidVerificationCodeException.class);

        assertThat(vc.getFailedAttempts()).isZero();
        verify(codeRepository, never()).save(any());
        verify(codeRepository, never()).saveAndFlush(any());
    }

    @Test
    void verifyCode_withWrongCode_incrementsFailedAttempts() {
        VerificationCode vc = newCode("test@example.com", "123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.findById(vc.getId())).thenReturn(Optional.of(vc));
        when(codeRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                .isInstanceOf(InvalidVerificationCodeException.class);

        assertThat(vc.getFailedAttempts()).isEqualTo(1);
        assertThat(vc.isUsed()).isFalse();
        verify(codeRepository).saveAndFlush(vc);
    }

    @Test
    void verifyCode_atThreshold_marksRowUsed() {
        VerificationCode vc = newCode("test@example.com", "123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.findById(vc.getId())).thenReturn(Optional.of(vc));
        when(codeRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        for (int i = 0; i < 4; i++) {
            assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                    .isInstanceOf(InvalidVerificationCodeException.class);
        }
        assertThat(vc.getFailedAttempts()).isEqualTo(4);
        assertThat(vc.isUsed()).isFalse();

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                .isInstanceOf(InvalidVerificationCodeException.class);

        assertThat(vc.getFailedAttempts()).isEqualTo(5);
        assertThat(vc.isUsed()).isTrue();
    }

    @Test
    void verifyCode_afterThresholdRowIsExcludedByQuery_nextVerifyFailsCleanly() {
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.empty());

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "123456"))
                .isInstanceOf(InvalidVerificationCodeException.class);

        verify(codeRepository, never()).saveAndFlush(any());
    }

    @Test
    void sendCode_incrementsIssuedCounter() {
        when(codeRepository.save(any(VerificationCode.class))).thenAnswer(inv -> inv.getArgument(0));
        when(emailService.sendVerificationCode(any(), any())).thenReturn(true);

        verificationService.sendCode("user@example.com");

        assertThat(meterRegistry.counter("reinasleo.verification.code.issued").count())
                .isEqualTo(1.0);
    }

    @Test
    void verifyCode_okPath_incrementsVerifiedOkCounter() {
        String plain = "123456";
        VerificationCode vc = newCode("test@example.com", plain, Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        verificationService.verifyCode("test@example.com", plain);

        assertThat(meterRegistry.counter("reinasleo.verification.code.verified", "outcome", "ok").count())
                .isEqualTo(1.0);
        assertThat(meterRegistry.counter("reinasleo.verification.code.verified", "outcome", "bad").count())
                .isZero();
    }

    @Test
    void verifyCode_wrongCode_incrementsVerifiedBadCounter() {
        VerificationCode vc = newCode("test@example.com", "123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.findById(vc.getId())).thenReturn(Optional.of(vc));
        when(codeRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                .isInstanceOf(InvalidVerificationCodeException.class);

        assertThat(meterRegistry.counter("reinasleo.verification.code.verified", "outcome", "bad").count())
                .isEqualTo(1.0);
        assertThat(meterRegistry.counter("reinasleo.verification.code.locked").count()).isZero();
    }

    @Test
    void verifyCode_atThreshold_incrementsLockedCounter() {
        VerificationCode vc = newCode("test@example.com", "123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.findById(vc.getId())).thenReturn(Optional.of(vc));
        when(codeRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                    .isInstanceOf(InvalidVerificationCodeException.class);
        }

        assertThat(meterRegistry.counter("reinasleo.verification.code.locked").count())
                .isEqualTo(1.0);
        assertThat(meterRegistry.counter("reinasleo.verification.code.verified", "outcome", "bad").count())
                .isEqualTo(5.0);
    }

    @Test
    void verifyCode_onOptimisticLockFailure_failsSafeWithoutBubbling() {
        VerificationCode vc = newCode("test@example.com", "123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.findById(vc.getId())).thenReturn(Optional.of(vc));
        when(codeRepository.saveAndFlush(any()))
                .thenThrow(new ObjectOptimisticLockingFailureException(VerificationCode.class, "id"));

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                .isInstanceOf(InvalidVerificationCodeException.class);

        assertThat(meterRegistry.counter("reinasleo.verification.code.locked").count()).isZero();
    }

    @Test
    void verifyCode_transientOptimisticLockFailure_retriesAndIncrements() {
        VerificationCode vc = newCode("test@example.com", "123456", Instant.now().plus(5, ChronoUnit.MINUTES));
        when(codeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc("test@example.com"))
                .thenReturn(Optional.of(vc));
        when(codeRepository.findById(vc.getId())).thenReturn(Optional.of(vc));
        when(codeRepository.saveAndFlush(any()))
                .thenThrow(new ObjectOptimisticLockingFailureException(VerificationCode.class, "id"))
                .thenAnswer(inv -> inv.getArgument(0));

        assertThatThrownBy(() -> verificationService.verifyCode("test@example.com", "000000"))
                .isInstanceOf(InvalidVerificationCodeException.class);

        verify(codeRepository, times(2)).saveAndFlush(any());
        assertThat(meterRegistry.counter("reinasleo.verification.code.verified", "outcome", "bad").count())
                .isEqualTo(1.0);
        assertThat(meterRegistry.counter("reinasleo.verification.code.locked").count()).isZero();
    }

    @Test
    void sendCode_whenEmailDeliveryFails_revokesIssuedCodeAndRethrows() {
        VerificationCode saved = newCode("user@example.com", "123456", Instant.now().plus(10, ChronoUnit.MINUTES));
        when(codeRepository.save(any(VerificationCode.class))).thenAnswer(inv -> {
            VerificationCode arg = inv.getArgument(0);
            if (arg.getId() == null) {
                var idField = VerificationCode.class.getDeclaredField("id");
                idField.setAccessible(true);
                idField.set(arg, saved.getId());
            }
            return arg;
        });
        when(codeRepository.findById(saved.getId())).thenReturn(Optional.of(saved));
        when(emailService.sendVerificationCode(any(), any()))
                .thenThrow(new EmailDeliveryException("Resend down"));

        assertThatThrownBy(() -> verificationService.sendCode("user@example.com"))
                .isInstanceOf(EmailDeliveryException.class);

        assertThat(saved.isUsed()).isTrue();
        verify(codeRepository, times(2)).save(any(VerificationCode.class));
        assertThat(meterRegistry.counter("reinasleo.verification.code.issued").count()).isZero();
    }

    @Test
    void sendCode_whenEmailServiceThrowsUnexpectedRuntimeException_revokesIssuedCodeAndRethrows() {
        VerificationCode saved = newCode("user@example.com", "123456", Instant.now().plus(10, ChronoUnit.MINUTES));
        when(codeRepository.save(any(VerificationCode.class))).thenAnswer(inv -> {
            VerificationCode arg = inv.getArgument(0);
            if (arg.getId() == null) {
                var idField = VerificationCode.class.getDeclaredField("id");
                idField.setAccessible(true);
                idField.set(arg, saved.getId());
            }
            return arg;
        });
        when(codeRepository.findById(saved.getId())).thenReturn(Optional.of(saved));
        when(emailService.sendVerificationCode(any(), any()))
                .thenThrow(new IllegalStateException("unexpected transport bug"));

        assertThatThrownBy(() -> verificationService.sendCode("user@example.com"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("unexpected transport bug");

        assertThat(saved.isUsed()).isTrue();
        verify(codeRepository, times(2)).save(any(VerificationCode.class));
        assertThat(meterRegistry.counter("reinasleo.verification.code.issued").count()).isZero();
    }

    @Test
    void sendCode_whenRevokeThrows_stillRethrowsOriginalDeliveryException() {
        VerificationCode saved = newCode("user@example.com", "123456", Instant.now().plus(10, ChronoUnit.MINUTES));
        when(codeRepository.save(any(VerificationCode.class))).thenAnswer(inv -> {
            VerificationCode arg = inv.getArgument(0);
            if (arg.getId() == null) {
                var idField = VerificationCode.class.getDeclaredField("id");
                idField.setAccessible(true);
                idField.set(arg, saved.getId());
            }
            return arg;
        });
        when(codeRepository.findById(saved.getId())).thenThrow(new IllegalStateException("db hiccup"));
        when(emailService.sendVerificationCode(any(), any()))
                .thenThrow(new EmailDeliveryException("Resend down"));

        assertThatThrownBy(() -> verificationService.sendCode("user@example.com"))
                .isInstanceOf(EmailDeliveryException.class)
                .hasMessage("Resend down");
    }

    private static VerificationCode newCode(String email, String plain, Instant expiresAt) {
        VerificationCode vc = new VerificationCode(email, sha256Hex(plain), expiresAt);
        try {
            var field = VerificationCode.class.getDeclaredField("id");
            field.setAccessible(true);
            field.set(vc, UUID.randomUUID());
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        return vc;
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
