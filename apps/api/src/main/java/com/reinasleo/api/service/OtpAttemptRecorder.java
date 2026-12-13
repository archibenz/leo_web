package com.reinasleo.api.service;

import com.reinasleo.api.model.TelegramDeleteChallenge;
import com.reinasleo.api.model.VerificationCode;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * Persists failed OTP verification attempts in an independent REQUIRES_NEW
 * transaction so caller rollbacks (e.g. InvalidVerificationCodeException in
 * AuthService.register or InvalidCredentialsException in AuthService.deleteAccount)
 * cannot reset failed_attempts back to 0.
 *
 * Uses TransactionTemplate instead of @Transactional(REQUIRES_NEW) so optimistic-lock
 * contention on @Version entities rolls back cleanly and can be retried outside the
 * inner transaction boundary without triggering UnexpectedRollbackException.
 */
@Component
public class OtpAttemptRecorder {

    static final int MAX_RACE_RETRIES = 6;

    public enum AttemptOutcome {
        INCREMENTED,
        LOCKED,
        RACE_CONFLICT,
        MISSING
    }

    private final VerificationCodeRepository verificationCodeRepository;
    private final TelegramDeleteChallengeRepository deleteChallengeRepository;
    private final TransactionTemplate requiresNewTx;

    @Autowired
    public OtpAttemptRecorder(VerificationCodeRepository verificationCodeRepository,
                              TelegramDeleteChallengeRepository deleteChallengeRepository,
                              PlatformTransactionManager transactionManager) {
        this.verificationCodeRepository = verificationCodeRepository;
        this.deleteChallengeRepository = deleteChallengeRepository;
        TransactionTemplate tt = new TransactionTemplate(transactionManager);
        tt.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.requiresNewTx = tt;
    }

    // Package-private fallback for pure unit tests without Spring TX infrastructure
    OtpAttemptRecorder(VerificationCodeRepository verificationCodeRepository,
                       TelegramDeleteChallengeRepository deleteChallengeRepository) {
        this.verificationCodeRepository = verificationCodeRepository;
        this.deleteChallengeRepository = deleteChallengeRepository;
        this.requiresNewTx = null;
    }

    public AttemptOutcome recordVerificationFailure(UUID codeId, int maxAttempts) {
        if (codeId == null) {
            return AttemptOutcome.MISSING;
        }
        return executeRequiresNew(() -> {
            VerificationCode vc = verificationCodeRepository.findById(codeId).orElse(null);
            if (vc == null
                    || vc.isUsed()
                    || vc.getExpiresAt().isBefore(Instant.now())
                    || vc.getFailedAttempts() >= maxAttempts) {
                return AttemptOutcome.MISSING;
            }
            vc.incrementFailedAttempts();
            boolean locked = vc.getFailedAttempts() >= maxAttempts;
            if (locked) {
                vc.markUsed();
            }
            verificationCodeRepository.saveAndFlush(vc);
            return locked ? AttemptOutcome.LOCKED : AttemptOutcome.INCREMENTED;
        });
    }

    public AttemptOutcome recordDeleteChallengeFailure(Long telegramId, int maxAttempts) {
        if (telegramId == null) {
            return AttemptOutcome.MISSING;
        }
        return executeRequiresNew(() -> {
            TelegramDeleteChallenge challenge = deleteChallengeRepository.findByTelegramId(telegramId).orElse(null);
            if (challenge == null
                    || challenge.getExpiresAt().isBefore(Instant.now())
                    || challenge.getFailedAttempts() >= maxAttempts) {
                return AttemptOutcome.MISSING;
            }
            challenge.incrementFailedAttempts();
            boolean locked = challenge.getFailedAttempts() >= maxAttempts;
            if (locked) {
                challenge.expire();
            }
            deleteChallengeRepository.saveAndFlush(challenge);
            return locked ? AttemptOutcome.LOCKED : AttemptOutcome.INCREMENTED;
        });
    }

    private AttemptOutcome executeRequiresNew(Supplier<AttemptOutcome> txBody) {
        for (int attempt = 0; attempt < MAX_RACE_RETRIES; attempt++) {
            try {
                AttemptOutcome outcome = requiresNewTx != null
                        ? requiresNewTx.execute(status -> txBody.get())
                        : txBody.get();
                return outcome != null ? outcome : AttemptOutcome.MISSING;
            } catch (OptimisticLockingFailureException ignored) {
                // REQUIRES_NEW already rolled back cleanly on exception; retry with fresh @Version.
            }
        }
        return AttemptOutcome.RACE_CONFLICT;
    }
}
