package com.reinasleo.api.service;

import com.reinasleo.api.dto.CollectionRequest;
import com.reinasleo.api.dto.CollectionResponse;
import com.reinasleo.api.model.Collection;
import com.reinasleo.api.repository.CollectionRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.service.storefront.NextRevalidator;
import com.reinasleo.api.service.storefront.StorefrontCaches;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class CollectionService {

    private static final List<String> CATALOG_CACHES =
            List.of("products", "collections", "homepage", "collectionNames", "storefront");

    private final CollectionRepository collectionRepository;
    private final ProductRepository productRepository;
    private final StorefrontCaches storefrontCaches;
    private final NextRevalidator nextRevalidator;
    private final AfterCommitExecutor afterCommitExecutor;

    public CollectionService(CollectionRepository collectionRepository,
                             ProductRepository productRepository,
                             StorefrontCaches storefrontCaches,
                             NextRevalidator nextRevalidator,
                             AfterCommitExecutor afterCommitExecutor) {
        this.collectionRepository = collectionRepository;
        this.productRepository = productRepository;
        this.storefrontCaches = storefrontCaches;
        this.nextRevalidator = nextRevalidator;
        this.afterCommitExecutor = afterCommitExecutor;
    }

    @Transactional(readOnly = true)
    public List<CollectionResponse> listAll() {
        Map<UUID, Long> counts = loadCounts();
        return collectionRepository.findAll().stream()
                .map(c -> toResponse(c, counts.getOrDefault(c.getId(), 0L)))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<CollectionResponse> listActive() {
        Map<UUID, Long> counts = loadCounts();
        return collectionRepository.findByActiveTrueOrderBySortOrderAsc().stream()
                .map(c -> toResponse(c, counts.getOrDefault(c.getId(), 0L)))
                .toList();
    }

    @Transactional(readOnly = true)
    public CollectionResponse getById(UUID id) {
        Collection c = collectionRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Collection not found"));
        return toResponse(c);
    }

    @Transactional(readOnly = true)
    public CollectionResponse getBySlug(String slug) {
        Collection c = collectionRepository.findBySlug(slug)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Collection not found"));
        return toResponse(c);
    }

    @Transactional
    public CollectionResponse create(CollectionRequest req) {
        Collection c = new Collection();
        c.setName(req.name());
        c.setSlug(generateSlug(req.name()));
        c.setDescription(req.description());
        c.setImageUrl(req.imageUrl());
        if (req.sortOrder() != null) {
            c.setSortOrder(req.sortOrder());
        }
        Collection saved = collectionRepository.save(c);
        evictCatalogCachesAfterCommit();
        return toResponse(saved);
    }

    @Transactional
    public CollectionResponse update(UUID id, CollectionRequest req) {
        Collection c = collectionRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Collection not found"));
        c.setName(req.name());
        c.setSlug(generateSlug(req.name()));
        c.setDescription(req.description());
        c.setImageUrl(req.imageUrl());
        if (req.sortOrder() != null) {
            c.setSortOrder(req.sortOrder());
        }
        Collection saved = collectionRepository.save(c);
        evictCatalogCachesAfterCommit();
        return toResponse(saved);
    }

    @Transactional
    public void deactivate(UUID id) {
        Collection c = collectionRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Collection not found"));
        c.setActive(false);
        collectionRepository.save(c);
        evictCatalogCachesAfterCommit();
    }

    @Transactional
    public void hardDelete(UUID id) {
        Collection c = collectionRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Collection not found"));
        productRepository.unlinkCollection(id);
        collectionRepository.delete(c);
        evictCatalogCachesAfterCommit();
    }

    private void evictCatalogCachesAfterCommit() {
        afterCommitExecutor.run(() -> {
            storefrontCaches.evict(CATALOG_CACHES);
            nextRevalidator.storefrontChanged();
        });
    }

    private String generateSlug(String name) {
        return name.toLowerCase()
                .replaceAll("[^a-z0-9\\s-]", "")
                .replaceAll("\\s+", "-")
                .replaceAll("-+", "-")
                .replaceAll("^-|-$", "");
    }

    private CollectionResponse toResponse(Collection c) {
        // SELECT COUNT(*) — no row materialisation. Previously this loaded
        // every active product in the collection just to call .size().
        long productCount = productRepository.countByCollectionIdAndActiveTrue(c.getId());
        return toResponse(c, productCount);
    }

    private CollectionResponse toResponse(Collection c, long productCount) {
        return new CollectionResponse(
                c.getId(), c.getName(), c.getSlug(), c.getDescription(),
                c.getImageUrl(), c.isActive(), c.getSortOrder(),
                productCount, c.getCreatedAt()
        );
    }

    private Map<UUID, Long> loadCounts() {
        Map<UUID, Long> result = new HashMap<>();
        for (Object[] row : productRepository.countActiveByCollection()) {
            if (row[0] != null) {
                result.put((UUID) row[0], (Long) row[1]);
            }
        }
        return result;
    }
}
