package com.reinasleo.api.service;

import com.reinasleo.api.repository.SiteEventRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

@Component
public class SiteEventCleanupTask {

    private static final Logger log = LoggerFactory.getLogger(SiteEventCleanupTask.class);
    static final int DEFAULT_RETENTION_DAYS = 365;
    static final int MIN_RETENTION_DAYS = 30;

    private final SiteEventRepository repository;
    private final int retentionDays;

    @Autowired
    public SiteEventCleanupTask(
            SiteEventRepository repository,
            @Value("${app.site-events.retention-days:365}") int retentionDays) {
        this.repository = repository;
        if (retentionDays < MIN_RETENTION_DAYS) {
            log.warn("Configured app.site-events.retention-days={} is below minimum {} days; falling back to {} days",
                    retentionDays, MIN_RETENTION_DAYS, DEFAULT_RETENTION_DAYS);
            this.retentionDays = DEFAULT_RETENTION_DAYS;
        } else {
            this.retentionDays = retentionDays;
        }
    }

    @Scheduled(cron = "0 30 3 * * *", zone = "UTC")
    @Transactional
    public void purgeExpired() {
        Instant cutoff = Instant.now().minus(retentionDays, ChronoUnit.DAYS);
        int removed = repository.deleteByOccurredAtBefore(cutoff);
        if (removed > 0) {
            log.info("Purged {} site events older than {} days (cutoff {})", removed, retentionDays, cutoff);
        }
    }

    int getRetentionDays() {
        return retentionDays;
    }
}
