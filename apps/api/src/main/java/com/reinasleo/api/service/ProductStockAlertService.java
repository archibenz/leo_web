package com.reinasleo.api.service;

import com.reinasleo.api.dto.ProductAlertResponse;
import com.reinasleo.api.event.BackInStockEvent;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.ProductStockAlert;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.ProductStockAlertRepository;
import com.reinasleo.api.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

@Service
public class ProductStockAlertService {

    private static final Logger log = LoggerFactory.getLogger(ProductStockAlertService.class);
    private static final String DEFAULT_PUBLIC_BASE_URL = "https://reinasleo.com";
    private static final Pattern SAFE_SLUG = Pattern.compile("^[a-z0-9][a-z0-9-]{0,127}$");

    private record PendingAlert(UUID alertId, Long telegramId) {}

    private record DispatchPlan(String productUrl, List<PendingAlert> targets) {}

    private final ProductStockAlertRepository alertRepository;
    private final ProductRepository productRepository;
    private final ProductModelRepository productModelRepository;
    private final UserRepository userRepository;
    private final TelegramNotifier telegramNotifier;
    private final TransactionTemplate readRequiresNewTx;
    private final TransactionTemplate writeRequiresNewTx;

    @Value("${app.public-base-url:https://reinasleo.com}")
    private String publicBaseUrl;

    @Autowired
    public ProductStockAlertService(ProductStockAlertRepository alertRepository,
                                    ProductRepository productRepository,
                                    ProductModelRepository productModelRepository,
                                    UserRepository userRepository,
                                    TelegramNotifier telegramNotifier,
                                    PlatformTransactionManager transactionManager) {
        this.alertRepository = alertRepository;
        this.productRepository = productRepository;
        this.productModelRepository = productModelRepository;
        this.userRepository = userRepository;
        this.telegramNotifier = telegramNotifier;
        if (transactionManager != null) {
            TransactionTemplate readTx = new TransactionTemplate(transactionManager);
            readTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            readTx.setReadOnly(true);
            this.readRequiresNewTx = readTx;

            TransactionTemplate writeTx = new TransactionTemplate(transactionManager);
            writeTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            this.writeRequiresNewTx = writeTx;
        } else {
            this.readRequiresNewTx = null;
            this.writeRequiresNewTx = null;
        }
    }

    // Package-private fallback for pure unit tests without Spring TX infrastructure
    ProductStockAlertService(ProductStockAlertRepository alertRepository,
                             ProductRepository productRepository,
                             ProductModelRepository productModelRepository,
                             UserRepository userRepository,
                             TelegramNotifier telegramNotifier) {
        this(alertRepository, productRepository, productModelRepository, userRepository, telegramNotifier, null);
    }

    @Transactional
    public ProductAlertResponse subscribe(User user, String productId) {
        productRepository.findById(productId)
                .filter(Product::isActive)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        if (!alertRepository.existsByUserIdAndProductId(user.getId(), productId)) {
            alertRepository.save(new ProductStockAlert(user.getId(), productId));
        }
        return new ProductAlertResponse(productId, true, user.getTelegramId() != null);
    }

    @Transactional
    public void unsubscribe(User user, String productId) {
        alertRepository.deleteByUserIdAndProductId(user.getId(), productId);
    }

    @Transactional(readOnly = true)
    public List<String> listProductIds(User user) {
        return alertRepository.findByUserId(user.getId()).stream()
                .map(ProductStockAlert::getProductId)
                .toList();
    }

    // AFTER_COMMIT listener runs outside any DB transaction so slow/retrying
    // Telegram HTTP requests never hold a Hikari connection. Reads and deletes
    // use short REQUIRES_NEW TransactionTemplates because the outer thread may
    // still hold the committed transaction synchronization until cleanup completes.
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onBackInStock(BackInStockEvent event) {
        DispatchPlan plan = execute(readRequiresNewTx, () -> loadDispatchPlan(event));
        if (plan == null || plan.targets().isEmpty()) {
            return;
        }

        List<UUID> succeededIds = new ArrayList<>();
        for (PendingAlert target : plan.targets()) {
            boolean sent;
            try {
                sent = telegramNotifier.sendBackInStock(
                        target.telegramId(), event.productTitle(), plan.productUrl());
            } catch (RuntimeException ex) {
                log.warn("Failed to dispatch back-in-stock alert {} for product {}: {}",
                        target.alertId(), event.productId(), ex.getMessage());
                sent = false;
            }
            if (sent && target.alertId() != null) {
                succeededIds.add(target.alertId());
            }
        }

        if (!succeededIds.isEmpty()) {
            execute(writeRequiresNewTx, () -> {
                alertRepository.deleteAllByIdInBatch(succeededIds);
                return null;
            });
        }
    }

    private DispatchPlan loadDispatchPlan(BackInStockEvent event) {
        List<ProductStockAlert> alerts = alertRepository.findByProductId(event.productId());
        if (alerts.isEmpty()) {
            return null;
        }
        String productUrl = resolveProductUrl(event);
        List<PendingAlert> targets = new ArrayList<>();
        for (ProductStockAlert alert : alerts) {
            userRepository.findActiveById(alert.getUserId())
                    .map(User::getTelegramId)
                    .ifPresent(telegramId -> targets.add(new PendingAlert(alert.getId(), telegramId)));
        }
        return new DispatchPlan(productUrl, targets);
    }

    private String resolveProductUrl(BackInStockEvent event) {
        String base = normalizedBaseUrl();
        String slug = event.modelSlug();
        if ((slug == null || slug.isBlank()) && event.productId() != null) {
            slug = productRepository.findById(event.productId())
                    .map(Product::getModelId)
                    .flatMap(productModelRepository::findById)
                    .map(ProductModel::getSlug)
                    .orElse(null);
        }
        String trimmedSlug = slug == null ? null : slug.trim();
        if (trimmedSlug != null && SAFE_SLUG.matcher(trimmedSlug).matches()) {
            return base + "/ru/product/" + trimmedSlug;
        }
        if (trimmedSlug != null && !trimmedSlug.isEmpty()) {
            log.warn("Ignoring invalid product slug '{}' for back-in-stock link of product {}",
                    trimmedSlug, event.productId());
        }
        return base + "/ru/shop";
    }

    private String normalizedBaseUrl() {
        if (publicBaseUrl == null || publicBaseUrl.isBlank()) {
            return DEFAULT_PUBLIC_BASE_URL;
        }
        String trimmed = publicBaseUrl.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        if (trimmed.isEmpty()) {
            return DEFAULT_PUBLIC_BASE_URL;
        }
        try {
            URI uri = URI.create(trimmed);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme != null && ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))
                    && host != null && !host.isBlank()) {
                return trimmed;
            }
        } catch (IllegalArgumentException ignored) {
            // Fall through to safe default below.
        }
        log.warn("Invalid app.public-base-url '{}', falling back to {}", trimmed, DEFAULT_PUBLIC_BASE_URL);
        return DEFAULT_PUBLIC_BASE_URL;
    }

    private static <T> T execute(TransactionTemplate template, Supplier<T> action) {
        if (template != null) {
            return template.execute(status -> action.get());
        }
        return action.get();
    }
}
