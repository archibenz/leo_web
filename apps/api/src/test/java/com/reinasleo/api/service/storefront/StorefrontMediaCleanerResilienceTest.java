package com.reinasleo.api.service.storefront;

import com.reinasleo.api.repository.CareGuideRepository;
import com.reinasleo.api.repository.CollectionRepository;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.ProductSetRepository;
import com.reinasleo.api.repository.StorefrontSectionRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StorefrontMediaCleanerResilienceTest {

    @Mock private ProductModelRepository models;
    @Mock private ProductRepository products;
    @Mock private ProductSetRepository sets;
    @Mock private StorefrontSectionRepository sections;
    @Mock private CollectionRepository collections;
    @Mock private CareGuideRepository careGuides;
    @Mock private PlatformTransactionManager txManager;

    @Test
    void afterCommitSwallowsPostCommitCleanupExceptions() {
        when(txManager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
        when(models.findAll()).thenThrow(new IllegalStateException("post-commit read failure"));

        StorefrontMediaCleaner cleaner = new StorefrontMediaCleaner(
                models, products, sets, sections, collections, careGuides, txManager);

        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            cleaner.forget(List.of("/uploads/products/orphan.jpg"));
            List<TransactionSynchronization> syncs = TransactionSynchronizationManager.getSynchronizations();
            assertThatCode(() -> syncs.forEach(TransactionSynchronization::afterCommit))
                    .doesNotThrowAnyException();
            verify(models).findAll();
        } finally {
            TransactionSynchronizationManager.clear();
        }
    }
}
