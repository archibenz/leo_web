package com.reinasleo.api.service;

import com.reinasleo.api.model.RevokedJwtToken;
import com.reinasleo.api.repository.RevokedJwtTokenRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RevokedJwtTokenServiceTest {

    @Mock
    private RevokedJwtTokenRepository repository;

    private RevokedJwtTokenService service;

    @BeforeEach
    void setUp() {
        service = new RevokedJwtTokenService(repository);
    }

    @Test
    void revoke_nullOrBlankToken_doesNothing() {
        service.revoke(null, Instant.now().plusSeconds(60));
        service.revoke("", Instant.now().plusSeconds(60));
        service.revoke("   ", Instant.now().plusSeconds(60));

        verifyNoInteractions(repository);
    }

    @Test
    void revoke_validToken_storesSha256HexAndExpiry() {
        String raw = "header.payload.signature";
        Instant exp = Instant.now().plus(2, ChronoUnit.HOURS);
        when(repository.existsById(anyString())).thenReturn(false);

        service.revoke(raw, exp);

        ArgumentCaptor<RevokedJwtToken> captor = ArgumentCaptor.forClass(RevokedJwtToken.class);
        verify(repository).save(captor.capture());
        RevokedJwtToken saved = captor.getValue();
        assertThat(saved.getTokenHash()).hasSize(64).matches("^[0-9a-f]{64}$");
        assertThat(saved.getTokenHash()).isEqualTo(RevokedJwtTokenService.sha256Hex(raw));
        assertThat(saved.getExpiresAt()).isEqualTo(exp);
        assertThat(saved.getRevokedAt()).isNotNull();
    }

    @Test
    void revoke_nullExpiry_fallsBackToPlusOneDay() {
        String raw = "token.without.exp";
        when(repository.existsById(anyString())).thenReturn(false);
        Instant before = Instant.now().plus(1, ChronoUnit.DAYS).minusSeconds(5);

        service.revoke(raw, null);

        ArgumentCaptor<RevokedJwtToken> captor = ArgumentCaptor.forClass(RevokedJwtToken.class);
        verify(repository).save(captor.capture());
        assertThat(captor.getValue().getExpiresAt()).isAfter(before);
    }

    @Test
    void revoke_alreadyRevoked_isIdempotent() {
        String raw = "already.revoked.jwt";
        when(repository.existsById(RevokedJwtTokenService.sha256Hex(raw))).thenReturn(true);

        service.revoke(raw, Instant.now().plusSeconds(600));

        verify(repository, never()).save(any());
    }

    @Test
    void revoke_concurrentPkRace_swallowsDataIntegrityViolation() {
        String raw = "racing.logout.jwt";
        when(repository.existsById(anyString())).thenReturn(false);
        when(repository.save(any(RevokedJwtToken.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate pk"));

        assertThatCode(() -> service.revoke(raw, Instant.now().plusSeconds(600)))
                .doesNotThrowAnyException();
    }

    @Test
    void isRevoked_handlesNullBlankAndLookup() {
        assertThat(service.isRevoked(null)).isFalse();
        assertThat(service.isRevoked("")).isFalse();
        assertThat(service.isRevoked("  ")).isFalse();
        verifyNoInteractions(repository);

        String raw = "some.jwt.value";
        String hash = RevokedJwtTokenService.sha256Hex(raw);
        when(repository.existsById(hash)).thenReturn(true);

        assertThat(service.isRevoked(raw)).isTrue();
    }
}
