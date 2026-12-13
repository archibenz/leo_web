package com.reinasleo.api.service;

import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Запускает побочный эффект (сброс кэшей, ревалидацию Next, уборку файлов)
 * строго ПОСЛЕ коммита текущей транзакции, если она активна, либо сразу —
 * когда транзакции нет (например, в изолированных модульных тестах).
 */
@Component
public class AfterCommitExecutor {

    public void run(Runnable task) {
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    task.run();
                }
            });
        } else {
            task.run();
        }
    }
}
