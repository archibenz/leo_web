package com.reinasleo.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.repository.ProductRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.URI;
import java.util.Collections;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SiteCatalogPublisherTest {
    private final ProductRepository products = mock(ProductRepository.class);
    private final EntityManager entityManager = mock(EntityManager.class);
    private final Query query = mock(Query.class);
    private final Query timeout = mock(Query.class);
    private final Query lock = mock(Query.class);
    private final SiteCatalogPublisher publisher = new SiteCatalogPublisher(products, entityManager,
            mock(PlatformTransactionManager.class), new ObjectMapper(), false, "", "", "");

    @BeforeEach
    void setupLock() {
        when(entityManager.createNativeQuery("SET LOCAL lock_timeout = '5s'")).thenReturn(timeout);
        when(entityManager.createNativeQuery(
                "SELECT singleton FROM site_catalog_publisher_lock WHERE singleton = true FOR UPDATE")).thenReturn(lock);
        when(lock.getSingleResult()).thenReturn(true);
    }

    @Test
    void snapshotUsesExactVariantIdAndKeepsNullSkuAndInactiveRows() {
        Product draft = mock(Product.class);
        when(draft.getId()).thenReturn("wb-raw-variant");
        when(draft.getTitle()).thenReturn("Draft");
        when(draft.isActive()).thenReturn(false);
        when(entityManager.createNativeQuery("SELECT nextval('site_catalog_generation')")).thenReturn(query);
        when(query.getSingleResult()).thenReturn(19L);
        when(products.findAll(any(Pageable.class))).thenReturn(new PageImpl<>(List.of(draft)));

        SiteCatalogPublisher.Snapshot snapshot = publisher.snapshot();
        assertThat(snapshot.generation()).isEqualTo(19);
        assertThat(snapshot.count()).isEqualTo(1);
        assertThat(snapshot.items().get(0).product_id()).isEqualTo("wb-raw-variant");
        assertThat(snapshot.items().get(0).sku()).isNull();
        assertThat(snapshot.items().get(0).active()).isFalse();
        InOrder ordering = inOrder(entityManager, timeout, lock, query, products);
        ordering.verify(entityManager).createNativeQuery("SET LOCAL lock_timeout = '5s'");
        ordering.verify(timeout).executeUpdate();
        ordering.verify(entityManager).createNativeQuery(
                "SELECT singleton FROM site_catalog_publisher_lock WHERE singleton = true FOR UPDATE");
        ordering.verify(lock).getSingleResult();
        ordering.verify(entityManager).createNativeQuery("SELECT nextval('site_catalog_generation')");
        ordering.verify(query).getSingleResult();
        ordering.verify(products).findAll(any(Pageable.class));
    }

    @Test
    void missingPublisherLockPreventsGenerationAndRead() {
        when(lock.getSingleResult()).thenReturn(false);
        assertThatThrownBy(publisher::snapshot).isInstanceOf(IllegalStateException.class);
        verifyNoInteractions(products, query);
    }

    @Test
    void publisherTransactionUsesReadCommittedAndNewTransaction() {
        TransactionTemplate tx = (TransactionTemplate) ReflectionTestUtils.getField(publisher, "snapshotTransaction");
        assertThat(tx).isNotNull();
        assertThat(tx.getIsolationLevel()).isEqualTo(TransactionDefinition.ISOLATION_READ_COMMITTED);
        assertThat(tx.getPropagationBehavior()).isEqualTo(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Test
    void oversizeFailsInsteadOfPublishingPartialCatalog() {
        Product row = mock(Product.class);
        when(entityManager.createNativeQuery("SELECT nextval('site_catalog_generation')")).thenReturn(query);
        when(query.getSingleResult()).thenReturn(20L);
        when(products.findAll(any(Pageable.class)))
                .thenReturn(new PageImpl<>(Collections.nCopies(SiteCatalogPublisher.MAX_PRODUCTS + 1, row)));
        assertThatThrownBy(publisher::snapshot).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void destinationRequiresTlsExceptLiteralLoopback() {
        assertThat(SiteCatalogPublisher.secureDestination(URI.create("https://analytics.example/snapshot"))).isTrue();
        assertThat(SiteCatalogPublisher.secureDestination(URI.create("http://127.0.0.1:8080/snapshot"))).isTrue();
        assertThat(SiteCatalogPublisher.secureDestination(URI.create("http://analytics.example/snapshot"))).isFalse();
        assertThat(SiteCatalogPublisher.secureDestination(URI.create("https://user@analytics.example/snapshot"))).isFalse();
    }
}
