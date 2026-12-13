package com.reinasleo.api.service;

import com.reinasleo.api.exception.BadRequestException;
import com.reinasleo.api.model.TelegramDeleteChallenge;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.function.Supplier;

/**
 * R8: одноразовый код подтверждения удаления аккаунта для TG-only пользователей.
 */
@Service
public class DeleteChallengeService {

    private static final Logger log = LoggerFactory.getLogger(DeleteChallengeService.class);

    private static final int CODE_LENGTH = 6;
    private static final int TTL_MINUTES = 5;
    private static final int MAX_ATTEMPTS = 5;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String DUMMY_HASH = "0".repeat(64);

    private final TelegramDeleteChallengeRepository repository;
    private final TelegramNotifier telegramNotifier;
    private final OtpAttemptRecorder otpAttemptRecorder;
    private final TransactionTemplate txTemplate;

    private final Counter issuedCounter;
    private final Counter consumedCounter;
    private final Counter failedCounter;
    private final Counter lockedCounter;

    @Autowired
    public DeleteChallengeService(TelegramDeleteChallengeRepository repository,
                                  TelegramNotifier telegramNotifier,
                                  OtpAttemptRecorder otpAttemptRecorder,
                                  MeterRegistry meters,
                                  PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.telegramNotifier = telegramNotifier;
        this.otpAttemptRecorder = otpAttemptRecorder;
        this.txTemplate = transactionManager != null ? new TransactionTemplate(transactionManager) : null;
        this.issuedCounter = Counter.builder("reinasleo.delete_challenge.issued").register(meters);
        this.consumedCounter = Counter.builder("reinasleo.delete_challenge.consumed").register(meters);
        this.failedCounter = Counter.builder("reinasleo.delete_challenge.failed")
                .tag("reason", "wrong_code")
                .register(meters);
        this.lockedCounter = Counter.builder("reinasleo.delete_challenge.locked").register(meters);
    }

    // Package-private fallback for pure unit tests without Spring TX infrastructure
    DeleteChallengeService(TelegramDeleteChallengeRepository repository,
                           TelegramNotifier telegramNotifier,
                           OtpAttemptRecorder otpAttemptRecorder,
                           MeterRegistry meters) {
        this(repository, telegramNotifier, otpAttemptRecorder, meters, null);
    }

    public void issueChallenge(Long telegramId) {
        if (telegramId == null) {
            throw new BadRequestException("telegram_id_required");
        }

        String code = generateCode();
        String codeHash = sha256Hex(code);
        Instant expiresAt = Instant.now().plus(TTL_MINUTES, ChronoUnit.MINUTES);

        executeInTransaction(() -> {
            TelegramDeleteChallenge challenge = repository.findByTelegramId(telegramId)
                    .orElseGet(() -> new TelegramDeleteChallenge(telegramId, codeHash, expiresAt));
            challenge.rotate(codeHash, expiresAt);
            repository.save(challenge);
            return null;
        });

        boolean delivered;
        try {
            delivered = telegramNotifier.sendDeleteChallenge(telegramId, code);
        } catch (RuntimeException ex) {
            compensateFailedChallenge(telegramId, codeHash);
            throw ex;
        }
        if (!delivered) {
            compensateFailedChallenge(telegramId, codeHash);
            log.warn("delete_challenge.delivery_failed telegram_id={}", telegramId);
            return;
        }
        issuedCounter.increment();
        log.info("delete_challenge.issued telegram_id={}", telegramId);
    }

    private void compensateFailedChallenge(Long telegramId, String codeHash) {
        executeInTransaction(() -> {
            repository.findByTelegramId(telegramId).ifPresent(ch -> {
                if (codeHash.equals(ch.getCodeHash())) {
                    repository.delete(ch);
                }
            });
            return null;
        });
    }

    private <T> T executeInTransaction(Supplier<T> action) {
        if (txTemplate != null) {
            return txTemplate.execute(status -> action.get());
        }
        return action.get();
    }

    @Transactional
    public boolean consumeCode(Long telegramId, String providedCode) {
        if (telegramId == null || providedCode == null || providedCode.isBlank()) {
            return false;
        }

        Optional<TelegramDeleteChallenge> maybe = repository.findByTelegramId(telegramId);
        String storedHash = maybe.map(TelegramDeleteChallenge::getCodeHash).orElse(DUMMY_HASH);
        String providedHash = sha256Hex(providedCode.trim());

        boolean hashMatches = MessageDigest.isEqual(
                providedHash.getBytes(StandardCharsets.US_ASCII),
                storedHash.getBytes(StandardCharsets.US_ASCII));

        if (maybe.isEmpty()) {
            return false;
        }

        TelegramDeleteChallenge challenge = maybe.get();
        boolean expired = challenge.getExpiresAt().isBefore(Instant.now());

        if (expired || !hashMatches) {
            if (!expired) {
                OtpAttemptRecorder.AttemptOutcome outcome =
                        otpAttemptRecorder.recordDeleteChallengeFailure(challenge.getTelegramId(), MAX_ATTEMPTS);
                if (outcome == OtpAttemptRecorder.AttemptOutcome.LOCKED) {
                    log.warn("delete_challenge.locked telegram_id={} attempts={}",
                            telegramId, MAX_ATTEMPTS);
                    lockedCounter.increment();
                } else if (outcome == OtpAttemptRecorder.AttemptOutcome.INCREMENTED) {
                    failedCounter.increment();
                }
            }
            return false;
        }

        repository.delete(challenge);
        consumedCounter.increment();
        log.info("delete_challenge.consumed telegram_id={}", telegramId);
        return true;
    }

    private static String generateCode() {
        int num = RANDOM.nextInt(1_000_000);
        return String.format("%0" + CODE_LENGTH + "d", num);
    }

    private static String sha256Hex(String plain) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(plain.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }
}
