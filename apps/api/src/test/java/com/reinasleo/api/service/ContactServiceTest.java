package com.reinasleo.api.service;

import com.reinasleo.api.dto.ContactRequest;
import com.reinasleo.api.model.ContactMessage;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

class ContactServiceTest {

    @Test
    void save_evictsOldestBeyondMaxCapacityAndKeepsOrder() {
        ContactService service = new ContactService();
        int total = ContactService.MAX_MESSAGES + 50;

        for (int i = 0; i < total; i++) {
            service.save(new ContactRequest("User " + i, "u" + i + "@example.com", "msg " + i));
        }

        List<ContactMessage> stored = service.list();
        assertThat(stored).hasSize(ContactService.MAX_MESSAGES);
        assertThat(stored.get(0).name()).isEqualTo("User 50");
        assertThat(stored.get(stored.size() - 1).name()).isEqualTo("User " + (total - 1));
    }

    @Test
    void save_concurrentWritesRemainBounded() throws Exception {
        ContactService service = new ContactService();
        int threads = 8;
        int perThread = 60;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(threads);
        try {
            for (int t = 0; t < threads; t++) {
                final int threadId = t;
                pool.submit(() -> {
                    try {
                        start.await();
                        for (int i = 0; i < perThread; i++) {
                            service.save(new ContactRequest(
                                    "T" + threadId + "-" + i,
                                    "t" + threadId + "@example.com",
                                    "hello"));
                        }
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    } finally {
                        done.countDown();
                    }
                });
            }
            start.countDown();
            assertThat(done.await(10, TimeUnit.SECONDS)).isTrue();
        } finally {
            pool.shutdownNow();
        }

        assertThat(service.list()).hasSize(ContactService.MAX_MESSAGES);
    }
}
