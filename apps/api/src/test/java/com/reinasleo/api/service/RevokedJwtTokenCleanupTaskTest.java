package com.reinasleo.api.service;

import com.reinasleo.api.model.RevokedJwtToken;
import com.reinasleo.api.repository.RevokedJwtTokenRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@Transactional
@ActiveProfiles("test")
class RevokedJwtTokenCleanupTaskTest {

    @Autowired private RevokedJwtTokenRepository repository;
    @Autowired private RevokedJwtTokenCleanupTask cleanupTask;

    @Test
    void purgeExpired_deletesOnlyExpiredTokens() {
        repository.deleteAll();
        String expiredHash = RevokedJwtTokenService.sha256Hex("expired-jwt-token");
        String activeHash = RevokedJwtTokenService.sha256Hex("active-jwt-token");

        repository.save(new RevokedJwtToken(expiredHash, Instant.now().minus(5, ChronoUnit.MINUTES)));
        repository.save(new RevokedJwtToken(activeHash, Instant.now().plus(2, ChronoUnit.HOURS)));
        repository.flush();

        cleanupTask.purgeExpired();

        assertThat(repository.existsById(expiredHash)).isFalse();
        assertThat(repository.existsById(activeHash)).isTrue();
    }
}
