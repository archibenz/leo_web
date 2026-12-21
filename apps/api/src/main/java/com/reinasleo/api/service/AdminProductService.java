package com.reinasleo.api.service;

import com.reinasleo.api.dto.*;
import com.reinasleo.api.event.BackInStockEvent;
import com.reinasleo.api.model.Collection;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.StockAlert;
import com.reinasleo.api.repository.BotVisitRepository;
import com.reinasleo.api.repository.CollectionRepository;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.ProductInterestEventRepository;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.StockAlertRepository;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.service.storefront.NextRevalidator;
import com.reinasleo.api.service.storefront.StorefrontCaches;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class AdminProductService {

    private static final List<String> CATALOG_CACHES =
            List.of("products", "collections", "homepage", "collectionNames", "storefront");

    private final ProductRepository productRepository;
    private final ProductModelRepository productModelRepository;
    private final CollectionRepository collectionRepository;
    private final StockAlertRepository stockAlertRepository;
    private final UserRepository userRepository;
    private final OrderRepository orderRepository;
    private final BotVisitRepository botVisitRepository;
    private final ProductInterestEventRepository productInterestEventRepository;
    private final ApplicationEventPublisher events;
    private final BelowCostGuard belowCost;
    private final StorefrontCaches storefrontCaches;
    private final NextRevalidator nextRevalidator;
    private final AfterCommitExecutor afterCommitExecutor;

    public AdminProductService(ProductRepository productRepository,
                               ProductModelRepository productModelRepository,
                               CollectionRepository collectionRepository,
                               StockAlertRepository stockAlertRepository,
                               UserRepository userRepository,
                               OrderRepository orderRepository,
                               BotVisitRepository botVisitRepository,
                               ProductInterestEventRepository productInterestEventRepository,
                               ApplicationEventPublisher events,
                               BelowCostGuard belowCost,
                               StorefrontCaches storefrontCaches,
                               NextRevalidator nextRevalidator,
                               AfterCommitExecutor afterCommitExecutor) {
        this.productRepository = productRepository;
        this.productModelRepository = productModelRepository;
        this.collectionRepository = collectionRepository;
        this.stockAlertRepository = stockAlertRepository;
        this.userRepository = userRepository;
        this.orderRepository = orderRepository;
        this.botVisitRepository = botVisitRepository;
        this.productInterestEventRepository = productInterestEventRepository;
        this.events = events;
        this.belowCost = belowCost;
        this.storefrontCaches = storefrontCaches;
        this.nextRevalidator = nextRevalidator;
        this.afterCommitExecutor = afterCommitExecutor;
    }

    @Transactional(readOnly = true)
    public List<AdminProductResponse> listAll() {
        List<Product> products = productRepository.findAll();
        Map<UUID, String> collectionNames = loadCollectionNamesFor(products);
        return products.stream()
                .map(p -> toAdminResponse(p, collectionNames))
                .toList();
    }

    private Map<UUID, String> loadCollectionNamesFor(List<Product> products) {
        Set<UUID> ids = products.stream()
                .map(Product::getCollectionId)
                .filter(java.util.Objects::nonNull)
                .collect(java.util.stream.Collectors.toSet());
        if (ids.isEmpty()) {
            return Map.of();
        }
        return collectionRepository.findAllById(ids).stream()
                .collect(java.util.stream.Collectors.toMap(
                        Collection::getId,
                        Collection::getName));
    }

    @Transactional(readOnly = true)
    public AdminProductResponse getById(String id) {
        Product p = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        return toAdminResponse(p);
    }

    @Transactional
    public AdminProductResponse create(AdminProductRequest req) {
        if (req.id() == null || req.id().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Product ID is required");
        }
        if (productRepository.existsById(req.id())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Product with this ID already exists");
        }

        // Запрет ДО записи, а не после: иначе отказ пришёл бы уже поверх
        // изменённой строки, и владелец увидел бы ошибку при сохранённой цене.
        belowCost.verify(candidates(req.id(), req));

        Product p = new Product();
        applyFields(p, req);
        p.setId(req.id());
        p.setTest(false); // Products added via admin are real
        Product saved = productRepository.save(p);
        checkStockAlerts(saved);
        evictCatalogCachesAfterCommit();
        return toAdminResponse(saved);
    }

    @Transactional
    public AdminProductResponse update(String id, AdminProductRequest req) {
        Product p = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        int oldStock = p.getStockQuantity();
        belowCost.verify(candidates(id, req));
        applyFields(p, req);
        Product saved = productRepository.save(p);
        checkStockAlerts(saved);
        publishBackInStock(oldStock, saved);
        evictCatalogCachesAfterCommit();
        return toAdminResponse(saved);
    }

    @Transactional
    public void deactivate(String id) {
        Product p = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        p.setActive(false);
        productRepository.save(p);
        evictCatalogCachesAfterCommit();
    }

    @Transactional
    public AdminProductResponse updateStock(String id, int quantity) {
        Product p = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        int oldStock = p.getStockQuantity();
        p.setStockQuantity(quantity);
        Product saved = productRepository.save(p);
        checkStockAlerts(saved);
        publishBackInStock(oldStock, saved);
        evictCatalogCachesAfterCommit();
        return toAdminResponse(saved);
    }

    @Transactional
    public void hardDelete(String id) {
        Product p = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        productRepository.delete(p);
        evictCatalogCachesAfterCommit();
    }

    private void evictCatalogCachesAfterCommit() {
        afterCommitExecutor.run(() -> {
            storefrontCaches.evict(CATALOG_CACHES);
            nextRevalidator.storefrontChanged();
        });
    }

    @Transactional(readOnly = true)
    public DashboardResponse getDashboard() {
        long totalProducts = productRepository.countByActiveTrueAndIsTestFalse();
        long totalCollections = collectionRepository.countByActiveTrue();
        long outOfStock = productRepository.countByActiveTrueAndIsTestFalseAndStockQuantityEquals(0);
        long totalAlerts = stockAlertRepository.countByAcknowledgedFalse();
        // Low stock: stock > 0 and stock <= 5 (default threshold), only real products
        long lowStock = productRepository.countByActiveTrueAndIsTestFalseAndStockQuantityGreaterThanAndStockQuantityLessThanEqual(0, 5);

        // KPI for director dashboard
        Instant sevenDaysAgo = Instant.now().minus(7, ChronoUnit.DAYS);
        long totalUsers = userRepository.countActive();
        long totalOrders = orderRepository.count();
        BigDecimal totalRevenue = orderRepository.sumTotalRevenue();
        long newUsers7d = userRepository.countByCreatedAtAfter(sevenDaysAgo);
        long newOrders7d = orderRepository.countByCreatedAtAfter(sevenDaysAgo);
        BigDecimal revenue7d = orderRepository.sumRevenueAfter(sevenDaysAgo);

        // Phase D — Telegram bot metrics
        long totalBotVisits = botVisitRepository.count();
        long botVisits7d = botVisitRepository.countByVisitedAtAfter(sevenDaysAgo);
        long uniqueBotUsers7d = botVisitRepository.countDistinctTelegramIdByVisitedAtAfter(sevenDaysAgo);

        return new DashboardResponse(
                totalProducts, totalCollections, lowStock, outOfStock, totalAlerts,
                totalUsers, totalOrders, totalRevenue,
                newUsers7d, newOrders7d, revenue7d,
                totalBotVisits, botVisits7d, uniqueBotUsers7d
        );
    }

    @Transactional(readOnly = true)
    public List<BotVisitStatPoint> getBotVisitStats(int days) {
        int safeDays = Math.max(1, Math.min(days, 365));
        Instant since = Instant.now().minus(safeDays, ChronoUnit.DAYS);
        return botVisitRepository.findVisitsByDayAfter(since).stream()
                .map(row -> new BotVisitStatPoint(
                        ((java.sql.Date) row[0]).toLocalDate(),
                        ((Number) row[1]).longValue(),
                        ((Number) row[2]).longValue()
                ))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<TopProductPoint> getTopProducts(String eventType, int days, int limit) {
        int safeDays = Math.max(1, Math.min(days, 365));
        int safeLimit = Math.max(1, Math.min(limit, 50));
        String safeEventType = (eventType == null || eventType.isBlank()) ? "add_to_favorite" : eventType;
        Instant since = Instant.now().minus(safeDays, ChronoUnit.DAYS);
        return productInterestEventRepository
                .findTopProducts(safeEventType, since, PageRequest.of(0, safeLimit))
                .stream()
                .map(row -> new TopProductPoint(
                        (String) row[0],
                        (String) row[1],
                        ((Number) row[2]).longValue()
                ))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<RegistrationStatPoint> getRegistrationStats(int days) {
        int safeDays = Math.max(1, Math.min(days, 365));
        Instant since = Instant.now().minus(safeDays, ChronoUnit.DAYS);
        return userRepository.findRegistrationsByDayAfter(since).stream()
                .map(row -> new RegistrationStatPoint(
                        ((java.sql.Date) row[0]).toLocalDate(),
                        ((Number) row[1]).longValue()
                ))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<RecentOrderResponse> getRecentOrders() {
        return orderRepository.findTop10ByOrderByCreatedAtDesc().stream()
                .map(o -> {
                    var user = o.getUser();
                    boolean deleted = user != null && user.getDeletedAt() != null;
                    String customerName = user == null
                            ? (o.getCustomerName() != null && !o.getCustomerName().isBlank() ? o.getCustomerName() : "Гость")
                            : deleted
                                    ? "[удалённый аккаунт]"
                                    : safeName(user.getName(), user.getSurname());
                    String customerEmail = user == null
                            ? o.getCustomerEmail()
                            : deleted
                                    ? "[deleted account]"
                                    : user.getEmail();
                    return new RecentOrderResponse(
                            o.getId(),
                            customerName,
                            customerEmail,
                            o.getStatus(),
                            o.getTotal(),
                            o.getItems() != null ? o.getItems().size() : 0,
                            o.getCreatedAt()
                    );
                })
                .toList();
    }

    private String safeName(String name, String surname) {
        StringBuilder sb = new StringBuilder();
        if (name != null && !name.isBlank()) sb.append(name);
        if (surname != null && !surname.isBlank()) {
            if (sb.length() > 0) sb.append(' ');
            sb.append(surname);
        }
        return sb.length() > 0 ? sb.toString() : "—";
    }

    @Transactional(readOnly = true)
    public List<StockAlertResponse> getAlerts() {
        List<StockAlert> alerts = stockAlertRepository.findByAcknowledgedFalseOrderByCreatedAtDesc();
        if (alerts.isEmpty()) {
            return List.of();
        }
        List<String> productIds = alerts.stream()
                .map(StockAlert::getProductId)
                .distinct()
                .toList();
        Map<String, Product> productsById = productRepository.findAllById(productIds).stream()
                .collect(java.util.stream.Collectors.toMap(Product::getId, p -> p));
        return alerts.stream()
                .map(alert -> {
                    Product p = productsById.get(alert.getProductId());
                    return new StockAlertResponse(
                            alert.getId(),
                            alert.getProductId(),
                            p != null ? p.getTitle() : "Unknown",
                            alert.getAlertType(),
                            p != null ? p.getStockQuantity() : 0,
                            alert.getCreatedAt()
                    );
                })
                .toList();
    }

    @Transactional
    public void acknowledgeAlert(java.util.UUID alertId) {
        StockAlert alert = stockAlertRepository.findById(alertId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Alert not found"));
        alert.setAcknowledged(true);
        stockAlertRepository.save(alert);
    }

    private void checkStockAlerts(Product p) {
        if (p.isTest()) return;

        if (p.getStockQuantity() == 0) {
            if (!stockAlertRepository.existsByProductIdAndAlertTypeAndAcknowledgedFalse(p.getId(), "out_of_stock")) {
                stockAlertRepository.save(new StockAlert(p.getId(), "out_of_stock"));
            }
        } else if (p.getStockQuantity() <= p.getLowStockThreshold()) {
            if (!stockAlertRepository.existsByProductIdAndAlertTypeAndAcknowledgedFalse(p.getId(), "low_stock")) {
                stockAlertRepository.save(new StockAlert(p.getId(), "low_stock"));
            }
        }
    }

    private void publishBackInStock(int oldStock, Product saved) {
        if (oldStock == 0 && saved.getStockQuantity() > 0 && !saved.isTest()) {
            String slug = saved.getModelId() != null
                    ? productModelRepository.findById(saved.getModelId())
                            .map(ProductModel::getSlug)
                            .orElse(null)
                    : null;
            events.publishEvent(new BackInStockEvent(saved.getId(), saved.getTitle(), slug));
        }
    }

    /**
     * Одна цена на проверку — та, что пишется в products.price.
     * Название берём из самого запроса: в отказе владельцу нужно, какую вещь
     * поправить, а не только «цена ниже себестоимости».
     */
    private static List<BelowCostGuard.Candidate> candidates(String productId, AdminProductRequest req) {
        if (req.price() == null) {
            return List.of();
        }
        String label = (req.title() == null || req.title().isBlank()) ? productId : req.title();
        return List.of(new BelowCostGuard.Candidate(productId, "price", req.price(), label));
    }

    private void applyFields(Product p, AdminProductRequest req) {
        p.setTitle(req.title());
        p.setDescription(req.description());
        p.setPrice(req.price());
        p.setCategory(req.category());
        p.setSizes(req.sizes());
        p.setCollectionId(req.collectionId());
        p.setStockQuantity(req.stockQuantity());
        p.setLowStockThreshold(req.lowStockThreshold() > 0 ? req.lowStockThreshold() : 5);
        p.setActive(req.active());
        p.setOccasion(req.occasion());
        p.setColor(req.color());
        p.setMaterial(req.material());
        p.setSubtitle(req.subtitle());
        p.setSku(req.sku());
        if (req.images() != null) {
            p.setImages(req.images());
        }
        p.setCareInstructions(req.careInstructions());
    }

    private AdminProductResponse toAdminResponse(Product p) {
        return toAdminResponse(p, null);
    }

    private AdminProductResponse toAdminResponse(Product p, Map<UUID, String> nameCache) {
        String collectionName = null;
        if (p.getCollectionId() != null) {
            collectionName = (nameCache != null)
                    ? nameCache.get(p.getCollectionId())
                    : collectionRepository.findById(p.getCollectionId())
                            .map(Collection::getName).orElse(null);
        }
        return new AdminProductResponse(
                p.getId(), p.getTitle(), p.getDescription(), p.getPrice(),
                p.getImage(), p.getCategory(), p.getSizes(),
                p.getCollectionId(), collectionName,
                p.getStockQuantity(), p.getLowStockThreshold(),
                p.isTest(), p.isActive(),
                p.getOccasion(), p.getColor(), p.getMaterial(),
                p.getSubtitle(), p.getSku(), p.getImages(),
                p.getCareInstructions(),
                p.getCreatedAt(), p.getUpdatedAt()
        );
    }
}
