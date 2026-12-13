package com.reinasleo.api.service;

import com.reinasleo.api.repository.SiteEventRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SiteEventCleanupTaskTest {

    @Mock
    private SiteEventRepository repository;

    @Test
    void purgeExpired_usesConfiguredRetentionDays() {
        when(repository.deleteByOccurredAtBefore(any())).thenReturn(42);
        SiteEventCleanupTask task = new SiteEventCleanupTask(repository, 180);

        Instant before = Instant.now().minus(180, ChronoUnit.DAYS);
        task.purgeExpired();
        Instant after = Instant.now().minus(180, ChronoUnit.DAYS);

        assertThat(task.getRetentionDays()).isEqualTo(180);
        ArgumentCaptor<Instant> cutoffCaptor = ArgumentCaptor.forClass(Instant.class);
        verify(repository).deleteByOccurredAtBefore(cutoffCaptor.capture());
        assertThat(cutoffCaptor.getValue()).isBetween(before.minusSeconds(1), after.plusSeconds(1));
    }

    @ParameterizedTest
    @ValueSource(ints = {-10, 0, 1, 29})
    void purgeExpired_below30DaysFloor_fallsBackTo365Days(int configuredDays) {
        when(repository.deleteByOccurredAtBefore(any())).thenReturn(0);
        SiteEventCleanupTask task = new SiteEventCleanupTask(repository, configuredDays);

        Instant before = Instant.now().minus(365, ChronoUnit.DAYS);
        task.purgeExpired();
        Instant after = Instant.now().minus(365, ChronoUnit.DAYS);

        assertThat(task.getRetentionDays()).isEqualTo(365);
        ArgumentCaptor<Instant> cutoffCaptor = ArgumentCaptor.forClass(Instant.class);
        verify(repository).deleteByOccurredAtBefore(cutoffCaptor.capture());
        assertThat(cutoffCaptor.getValue()).isBetween(before.minusSeconds(1), after.plusSeconds(1));
    }

    @Test
    void constructor_acceptsMinimumBoundaryOf30Days() {
        SiteEventCleanupTask task = new SiteEventCleanupTask(repository, 30);

        assertThat(task.getRetentionDays()).isEqualTo(30);
    }
}
