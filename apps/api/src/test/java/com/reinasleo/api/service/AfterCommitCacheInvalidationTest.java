package com.reinasleo.api.service;

import com.reinasleo.api.dto.CareGuideRequest;
import com.reinasleo.api.dto.CollectionRequest;
import com.reinasleo.api.dto.LocalizedText;
import com.reinasleo.api.dto.MarketplacePriceItemRequest;
import com.reinasleo.api.dto.SiteTextsRequest;
import com.reinasleo.api.dto.SocialLink;
import com.reinasleo.api.dto.SocialLinksRequest;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.repository.CareGuideRepository;
import com.reinasleo.api.repository.CollectionRepository;
import com.reinasleo.api.repository.MarketplacePriceRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.SiteConfigRepository;
import com.reinasleo.api.service.storefront.NextRevalidator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

@SpringBootTest
@ActiveProfiles("test")
class AfterCommitCacheInvalidationTest {

    private static final List<String> CATALOG_CACHES =
            List.of("products", "collections", "homepage", "collectionNames", "storefront");

    @Autowired private AdminProductService adminProductService;
    @Autowired private CollectionService collectionService;
    @Autowired private CareGuideService careGuideService;
    @Autowired private SiteSocialsService siteSocialsService;
    @Autowired private SiteTextsService siteTextsService;
    @Autowired private MarketplacePriceIntakeService marketplacePriceIntakeService;
    @Autowired private ProductRepository productRepository;
    @Autowired private CollectionRepository collectionRepository;
    @Autowired private CareGuideRepository careGuideRepository;
    @Autowired private SiteConfigRepository siteConfigRepository;
    @Autowired private MarketplacePriceRepository marketplacePriceRepository;
    @Autowired private CacheManager cacheManager;
    @Autowired private PlatformTransactionManager txManager;

    @MockitoBean private NextRevalidator nextRevalidator;

    private TransactionTemplate tx;
    private String productId;
    private UUID collectionId;
    private UUID careGuideId;

    @BeforeEach
    void setUp() {
        tx = new TransactionTemplate(txManager);
        reset(nextRevalidator);
        productId = "wb-cache-" + UUID.randomUUID();
        Product p = new Product();
        p.setId(productId);
        p.setTitle("Cache Test Product");
        p.setPrice(new BigDecimal("10000"));
        p.setActive(true);
        productRepository.save(p);
    }

    @AfterEach
    void tearDown() {
        marketplacePriceRepository.deleteAll();
        if (productId != null && productRepository.existsById(productId)) {
            productRepository.deleteById(productId);
        }
        if (collectionId != null && collectionRepository.existsById(collectionId)) {
            collectionRepository.deleteById(collectionId);
        }
        if (careGuideId != null && careGuideRepository.existsById(careGuideId)) {
            careGuideRepository.deleteById(careGuideId);
        }
        siteConfigRepository.deleteById("social_links");
        siteConfigRepository.deleteById("site_texts");
    }

    private void warmCaches(List<String> names) {
        for (String name : names) {
            Cache cache = Objects.requireNonNull(cacheManager.getCache(name), name);
            cache.put("warm-key", "warm-value");
        }
    }

    private boolean isCachePresent(String name) {
        Cache cache = Objects.requireNonNull(cacheManager.getCache(name), name);
        return cache.get("warm-key") != null;
    }

    @Test
    void adminProductUpdate_rollbackPreservesCachesAndSkipsRevalidation_commitDropsThem() {
        warmCaches(CATALOG_CACHES);

        tx.executeWithoutResult(status -> {
            adminProductService.updateStock(productId, 5);
            // Must NOT evict before commit
            for (String name : CATALOG_CACHES) {
                assertThat(isCachePresent(name)).as("cache %s before commit", name).isTrue();
            }
            status.setRollbackOnly();
        });

        for (String name : CATALOG_CACHES) {
            assertThat(isCachePresent(name)).as("cache %s after rollback", name).isTrue();
        }
        verify(nextRevalidator, never()).storefrontChanged();

        adminProductService.updateStock(productId, 7);

        for (String name : CATALOG_CACHES) {
            assertThat(isCachePresent(name)).as("cache %s after commit", name).isFalse();
        }
        verify(nextRevalidator, times(1)).storefrontChanged();
    }

    @Test
    void collectionService_rollbackPreservesCachesAndSkipsRevalidation_commitDropsThem() {
        warmCaches(CATALOG_CACHES);
        String name = "Col " + UUID.randomUUID();

        tx.executeWithoutResult(status -> {
            collectionService.create(new CollectionRequest(name, "desc", null, 1));
            status.setRollbackOnly();
        });

        for (String cacheName : CATALOG_CACHES) {
            assertThat(isCachePresent(cacheName)).isTrue();
        }
        verify(nextRevalidator, never()).storefrontChanged();

        collectionId = collectionService.create(new CollectionRequest(name, "desc", null, 1)).id();

        for (String cacheName : CATALOG_CACHES) {
            assertThat(isCachePresent(cacheName)).isFalse();
        }
        verify(nextRevalidator, times(1)).storefrontChanged();
    }

    @Test
    void careGuideService_rollbackPreservesCareGuidesCache_commitDropsIt() {
        warmCaches(List.of("careGuides"));

        tx.executeWithoutResult(status -> {
            careGuideService.create(new CareGuideRequest("Silk Care", "desc", "tips", null, null, 1, true));
            status.setRollbackOnly();
        });

        assertThat(isCachePresent("careGuides")).isTrue();
        verify(nextRevalidator, never()).storefrontChanged();

        careGuideId = careGuideService.create(
                new CareGuideRequest("Silk Care", "desc", "tips", null, null, 1, true)).id();

        assertThat(isCachePresent("careGuides")).isFalse();
        verify(nextRevalidator, times(1)).storefrontChanged();
    }

    @Test
    void siteSocialsAndSiteTexts_doNotRevalidateOnRollback() {
        tx.executeWithoutResult(status -> {
            siteSocialsService.save(new SocialLinksRequest(
                    List.of(new SocialLink("telegram", "https://t.me/reinasleo", true))));
            status.setRollbackOnly();
        });
        tx.executeWithoutResult(status -> {
            siteTextsService.save(new SiteTextsRequest(
                    Map.of("white.sets.title", new LocalizedText("Образы", "Sets")), null));
            status.setRollbackOnly();
        });

        verify(nextRevalidator, never()).storefrontChanged();

        siteSocialsService.save(new SocialLinksRequest(
                List.of(new SocialLink("telegram", "https://t.me/reinasleo", true))));
        verify(nextRevalidator, times(1)).storefrontChanged();
    }

    @Test
    void marketplacePriceIntake_evictsAndRevalidatesOnlyAfterCommitWhenUpdatedPositive() {
        warmCaches(List.of("storefront", "products", "homepage", "lookbook"));
        MarketplacePriceItemRequest item = new MarketplacePriceItemRequest(
                productId, "ozon", 500000L, 120000L, Instant.parse("2026-12-01T10:00:00Z"));

        // Rollback with updated > 0: must NOT evict or revalidate
        tx.executeWithoutResult(status -> {
            var res = marketplacePriceIntakeService.intake(List.of(item));
            assertThat(res.updated()).isEqualTo(1);
            assertThat(isCachePresent("storefront")).isTrue();
            status.setRollbackOnly();
        });
        assertThat(isCachePresent("storefront")).isTrue();
        verify(nextRevalidator, never()).storefrontChanged();

        // Unknown product only -> updated == 0: must NOT evict or revalidate
        var skippedRes = marketplacePriceIntakeService.intake(List.of(
                new MarketplacePriceItemRequest("wb-missing", "ozon", 500000L, 120000L,
                        Instant.parse("2026-12-01T10:00:00Z"))));
        assertThat(skippedRes.updated()).isZero();
        assertThat(isCachePresent("storefront")).isTrue();
        verify(nextRevalidator, never()).storefrontChanged();

        // Valid commit with updated > 0: MUST evict and revalidate
        var firstCommit = marketplacePriceIntakeService.intake(List.of(item));
        assertThat(firstCommit.updated()).isEqualTo(1);
        assertThat(isCachePresent("storefront")).isFalse();
        verify(nextRevalidator, times(1)).storefrontChanged();

        // Repeat identical payload -> updated == 0: MUST NOT evict or revalidate again
        warmCaches(List.of("storefront"));
        var secondCommit = marketplacePriceIntakeService.intake(List.of(item));
        assertThat(secondCommit.updated()).isZero();
        assertThat(secondCommit.unchanged()).isEqualTo(1);
        assertThat(isCachePresent("storefront")).isTrue();
        verify(nextRevalidator, times(1)).storefrontChanged();
    }
}
