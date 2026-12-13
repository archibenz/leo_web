package com.reinasleo.api.service;

import com.reinasleo.api.dto.CareGuideRequest;
import com.reinasleo.api.dto.CareGuideResponse;
import com.reinasleo.api.model.CareGuide;
import com.reinasleo.api.repository.CareGuideRepository;
import com.reinasleo.api.service.storefront.NextRevalidator;
import com.reinasleo.api.service.storefront.StorefrontCaches;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@Service
public class CareGuideService {

    private static final List<String> CARE_GUIDE_CACHES = List.of("careGuides");

    private final CareGuideRepository careGuideRepository;
    private final StorefrontCaches storefrontCaches;
    private final NextRevalidator nextRevalidator;
    private final AfterCommitExecutor afterCommitExecutor;

    public CareGuideService(CareGuideRepository careGuideRepository,
                            StorefrontCaches storefrontCaches,
                            NextRevalidator nextRevalidator,
                            AfterCommitExecutor afterCommitExecutor) {
        this.careGuideRepository = careGuideRepository;
        this.storefrontCaches = storefrontCaches;
        this.nextRevalidator = nextRevalidator;
        this.afterCommitExecutor = afterCommitExecutor;
    }

    @Cacheable(value = "careGuides", key = "'active'")
    @Transactional(readOnly = true)
    public List<CareGuideResponse> listActive() {
        return careGuideRepository.findByActiveTrueOrderBySortOrderAsc().stream()
                .map(this::toResponse)
                .toList();
    }

    @Cacheable(value = "careGuides", key = "'all'")
    @Transactional(readOnly = true)
    public List<CareGuideResponse> listAll() {
        return careGuideRepository.findAllByOrderBySortOrderAsc().stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public CareGuideResponse getById(UUID id) {
        CareGuide g = careGuideRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Care guide not found"));
        return toResponse(g);
    }

    @Transactional
    public CareGuideResponse create(CareGuideRequest req) {
        CareGuide g = new CareGuide();
        applyRequest(g, req);
        CareGuide saved = careGuideRepository.save(g);
        evictCareGuidesAfterCommit();
        return toResponse(saved);
    }

    @Transactional
    public CareGuideResponse update(UUID id, CareGuideRequest req) {
        CareGuide g = careGuideRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Care guide not found"));
        applyRequest(g, req);
        CareGuide saved = careGuideRepository.save(g);
        evictCareGuidesAfterCommit();
        return toResponse(saved);
    }

    @Transactional
    public void delete(UUID id) {
        CareGuide g = careGuideRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Care guide not found"));
        careGuideRepository.delete(g);
        evictCareGuidesAfterCommit();
    }

    private void evictCareGuidesAfterCommit() {
        afterCommitExecutor.run(() -> {
            storefrontCaches.evict(CARE_GUIDE_CACHES);
            nextRevalidator.storefrontChanged();
        });
    }

    private void applyRequest(CareGuide g, CareGuideRequest req) {
        g.setTitle(req.title());
        g.setDescription(req.description());
        g.setTips(req.tips());
        g.setImage(req.image());
        if (req.careSymbols() != null) g.setCareSymbols(req.careSymbols());
        if (req.sortOrder() != null) g.setSortOrder(req.sortOrder());
        if (req.active() != null) g.setActive(req.active());
    }

    private CareGuideResponse toResponse(CareGuide g) {
        return new CareGuideResponse(
                g.getId(), g.getTitle(), g.getDescription(), g.getTips(),
                g.getImage(), g.getCareSymbols(), g.getSortOrder(),
                g.isActive(), g.getCreatedAt()
        );
    }
}
