package com.reinasleo.api.service;

import com.reinasleo.api.model.RevokedJwtToken;
import com.reinasleo.api.repository.RevokedJwtTokenRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;

@Service
public class RevokedJwtTokenService {

    private final RevokedJwtTokenRepository repository;
    private final TransactionTemplate requiresNewTx;

    @Autowired
    public RevokedJwtTokenService(RevokedJwtTokenRepository repository,
                                  PlatformTransactionManager transactionManager) {
        this.repository = repository;
        if (transactionManager != null) {
            TransactionTemplate tt = new TransactionTemplate(transactionManager);
            tt.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            this.requiresNewTx = tt;
        } else {
            this.requiresNewTx = null;
        }
    }

    public RevokedJwtTokenService(RevokedJwtTokenRepository repository) {
        this(repository, null);
    }

    public void revoke(String rawToken, Instant expiresAt) {
        if (rawToken == null || rawToken.isBlank()) {
            return;
        }
        String hash = sha256Hex(rawToken);
        Instant effectiveExpiry = expiresAt != null
                ? expiresAt
                : Instant.now().plus(1, ChronoUnit.DAYS);
        try {
            Runnable action = () -> {
                if (repository.existsById(hash)) {
                    return;
                }
                repository.save(new RevokedJwtToken(hash, effectiveExpiry));
                if (requiresNewTx != null) {
                    repository.flush();
                }
            };
            if (requiresNewTx != null) {
                requiresNewTx.executeWithoutResult(status -> action.run());
            } else {
                action.run();
            }
        } catch (DataIntegrityViolationException ignored) {
            // Concurrent PK insert on double-logout is idempotent.
        }
    }

    public boolean isRevoked(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            return false;
        }
        return repository.existsById(sha256Hex(rawToken));
    }

    static String sha256Hex(String rawToken) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(rawToken.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm unavailable", e);
        }
    }
}
