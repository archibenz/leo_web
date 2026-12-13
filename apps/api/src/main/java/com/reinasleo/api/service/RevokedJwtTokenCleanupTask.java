package com.reinasleo.api.service;

import com.reinasleo.api.repository.RevokedJwtTokenRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

@Component
public class RevokedJwtTokenCleanupTask {

    private static final Logger log = LoggerFactory.getLogger(RevokedJwtTokenCleanupTask.class);

    private final RevokedJwtTokenRepository repository;

    public RevokedJwtTokenCleanupTask(RevokedJwtTokenRepository repository) {
        this.repository = repository;
    }

    @Scheduled(cron = "0 15 3 * * *", zone = "UTC")
    @Transactional
    public void purgeExpired() {
        Instant now = Instant.now();
        int removed = repository.deleteByExpiresAtBefore(now);
        if (removed > 0) {
            log.info("Purged {} expired revoked JWT tokens (cutoff {})", removed, now);
        }
    }
}
