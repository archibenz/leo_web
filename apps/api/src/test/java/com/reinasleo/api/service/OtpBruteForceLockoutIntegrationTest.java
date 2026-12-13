package com.reinasleo.api.service;

import com.reinasleo.api.dto.DeleteAccountRequest;
import com.reinasleo.api.dto.RegisterRequest;
import com.reinasleo.api.exception.InvalidCredentialsException;
import com.reinasleo.api.exception.InvalidVerificationCodeException;
import com.reinasleo.api.model.TelegramDeleteChallenge;
import com.reinasleo.api.model.User;
import com.reinasleo.api.model.VerificationCode;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
class OtpBruteForceLockoutIntegrationTest {

    @Autowired private AuthService authService;
    @Autowired private VerificationCodeRepository verificationCodeRepository;
    @Autowired private TelegramDeleteChallengeRepository deleteChallengeRepository;
    @Autowired private UserRepository userRepository;

    @AfterEach
    void tearDown() {
        verificationCodeRepository.deleteAll();
        deleteChallengeRepository.deleteAll();
        userRepository.deleteAll();
    }

    @Test
    void register_fiveWrongVerificationCodesPersistAndLockOutRealCodeDespiteRollback() {
        String email = "bruteforce@example.com";
        String realCode = "654321";
        VerificationCode vc = verificationCodeRepository.save(new VerificationCode(
                email, sha256Hex(realCode), Instant.now().plus(10, ChronoUnit.MINUTES)));

        for (int i = 0; i < 5; i++) {
            RegisterRequest badReq = new RegisterRequest(
                    email, "000000", "Anna", null, "Password123",
                    null, false, false, false, false, true);
            assertThatThrownBy(() -> authService.register(badReq))
                    .isInstanceOf(InvalidVerificationCodeException.class);
        }

        VerificationCode reloaded = verificationCodeRepository.findById(vc.getId()).orElseThrow();
        assertThat(reloaded.getFailedAttempts()).isEqualTo(5);
        assertThat(reloaded.isUsed()).isTrue();

        RegisterRequest realReq = new RegisterRequest(
                email, realCode, "Anna", null, "Password123",
                null, false, false, false, false, true);
        assertThatThrownBy(() -> authService.register(realReq))
                .isInstanceOf(InvalidVerificationCodeException.class);
        assertThat(userRepository.findByEmailIgnoreCase(email)).isEmpty();
    }

    @Test
    void register_concurrentWrongVerificationCodesDoNotThrow500AndPersistLockout() throws Exception {
        String email = "bruteforce-concurrent@example.com";
        String realCode = "654321";
        VerificationCode vc = verificationCodeRepository.save(new VerificationCode(
                email, sha256Hex(realCode), Instant.now().plus(10, ChronoUnit.MINUTES)));

        List<Throwable> errors = runConcurrently(4, () -> authService.register(new RegisterRequest(
                email, "000000", "Anna", null, "Password123",
                null, false, false, false, false, true)));

        assertThat(errors).hasSize(4);
        assertThat(errors).allSatisfy(t -> assertThat(t).isInstanceOf(InvalidVerificationCodeException.class));

        VerificationCode afterFour = verificationCodeRepository.findById(vc.getId()).orElseThrow();
        assertThat(afterFour.getFailedAttempts()).isEqualTo(4);
        assertThat(afterFour.isUsed()).isFalse();

        assertThatThrownBy(() -> authService.register(new RegisterRequest(
                email, "000000", "Anna", null, "Password123",
                null, false, false, false, false, true)))
                .isInstanceOf(InvalidVerificationCodeException.class);

        VerificationCode locked = verificationCodeRepository.findById(vc.getId()).orElseThrow();
        assertThat(locked.getFailedAttempts()).isEqualTo(5);
        assertThat(locked.isUsed()).isTrue();

        assertThatThrownBy(() -> authService.register(new RegisterRequest(
                email, realCode, "Anna", null, "Password123",
                null, false, false, false, false, true)))
                .isInstanceOf(InvalidVerificationCodeException.class);
        assertThat(userRepository.findByEmailIgnoreCase(email)).isEmpty();
    }

    @Test
    void deleteAccount_fiveWrongTelegramCodesPersistAndLockOutRealCodeDespiteRollback() {
        long telegramId = 99887766L;
        String realCode = "777888";
        User tgUser = userRepository.save(new User(telegramId, "+79001112233", "Dana"));
        deleteChallengeRepository.save(new TelegramDeleteChallenge(
                telegramId, sha256Hex(realCode), Instant.now().plus(5, ChronoUnit.MINUTES)));

        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> authService.deleteAccount(tgUser, new DeleteAccountRequest("000000", "DELETE")))
                    .isInstanceOf(InvalidCredentialsException.class);
        }

        TelegramDeleteChallenge reloaded = deleteChallengeRepository.findByTelegramId(telegramId).orElseThrow();
        assertThat(reloaded.getFailedAttempts()).isEqualTo(5);
        assertThat(reloaded.getExpiresAt()).isBefore(Instant.now());

        assertThatThrownBy(() -> authService.deleteAccount(tgUser, new DeleteAccountRequest(realCode, "DELETE")))
                .isInstanceOf(InvalidCredentialsException.class);
        assertThat(userRepository.findById(tgUser.getId()).orElseThrow().getDeletedAt()).isNull();
    }

    @Test
    void deleteAccount_concurrentWrongTelegramCodesDoNotThrow500AndPersistLockout() throws Exception {
        long telegramId = 88776655L;
        String realCode = "777888";
        User tgUser = userRepository.save(new User(telegramId, "+79001112244", "Dina"));
        deleteChallengeRepository.save(new TelegramDeleteChallenge(
                telegramId, sha256Hex(realCode), Instant.now().plus(5, ChronoUnit.MINUTES)));

        List<Throwable> errors = runConcurrently(4,
                () -> authService.deleteAccount(tgUser, new DeleteAccountRequest("000000", "DELETE")));

        assertThat(errors).hasSize(4);
        assertThat(errors).allSatisfy(t -> assertThat(t).isInstanceOf(InvalidCredentialsException.class));

        TelegramDeleteChallenge afterFour = deleteChallengeRepository.findByTelegramId(telegramId).orElseThrow();
        assertThat(afterFour.getFailedAttempts()).isEqualTo(4);

        assertThatThrownBy(() -> authService.deleteAccount(tgUser, new DeleteAccountRequest("000000", "DELETE")))
                .isInstanceOf(InvalidCredentialsException.class);

        TelegramDeleteChallenge locked = deleteChallengeRepository.findByTelegramId(telegramId).orElseThrow();
        assertThat(locked.getFailedAttempts()).isEqualTo(5);
        assertThat(locked.getExpiresAt()).isBefore(Instant.now());

        assertThatThrownBy(() -> authService.deleteAccount(tgUser, new DeleteAccountRequest(realCode, "DELETE")))
                .isInstanceOf(InvalidCredentialsException.class);
        assertThat(userRepository.findById(tgUser.getId()).orElseThrow().getDeletedAt()).isNull();
    }

    private static List<Throwable> runConcurrently(int threads, Runnable task) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Throwable> errors = Collections.synchronizedList(new ArrayList<>());
        List<Future<?>> futures = new ArrayList<>();
        try {
            for (int i = 0; i < threads; i++) {
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    try {
                        start.await();
                        task.run();
                    } catch (Throwable t) {
                        errors.add(t);
                    }
                }));
            }
            assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            for (Future<?> f : futures) {
                f.get(30, TimeUnit.SECONDS);
            }
        } finally {
            pool.shutdownNow();
        }
        return errors;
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
