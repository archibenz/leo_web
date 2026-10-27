package com.reinasleo.api.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.repository.ProductRepository;
import jakarta.persistence.EntityManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;

/** Full Site catalog snapshot; disabled until independently configured. */
@Service
public class SiteCatalogPublisher {
    static final int MAX_PRODUCTS = 5000;
    static final int MAX_BODY = 2_000_000;
    private static final Logger log = LoggerFactory.getLogger(SiteCatalogPublisher.class);
    private final ProductRepository products;
    private final EntityManager entityManager;
    private final TransactionTemplate snapshotTransaction;
    private final ObjectMapper json;
    private final String url;
    private final String secret;
    private final String sharedIngestSecret;
    private final boolean enabled;
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5)).build();

    public record Item(String product_id, String title, String sku, String color, String sizes, boolean active) {}
    public record Snapshot(long generation, int count, List<Item> items) {}

    public SiteCatalogPublisher(ProductRepository products, EntityManager entityManager,
            PlatformTransactionManager transactions, ObjectMapper json,
            @Value("${SITE_CATALOG_PUBLISH_ENABLED:false}") boolean enabled,
            @Value("${SITE_CATALOG_INGEST_URL:}") String url,
            @Value("${SITE_CATALOG_INGEST_SECRET:}") String secret,
            @Value("${app.analytics.ingest-secret}") String sharedIngestSecret) {
        this.products = products;
        this.entityManager = entityManager;
        this.json = json;
        this.enabled = enabled;
        this.url = url;
        this.secret = secret;
        this.sharedIngestSecret = sharedIngestSecret;
        this.snapshotTransaction = new TransactionTemplate(transactions);
        // The catalog SELECT must obtain a fresh snapshot after a competing
        // publisher releases the database row lock; REPEATABLE READ is unsafe.
        this.snapshotTransaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        this.snapshotTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Scheduled(cron = "0 37 * * * *", zone = "Europe/Moscow")
    public void publish() {
        if (!enabled) return;
        if (url.isBlank() || secret.length() < 16 || secret.equals(sharedIngestSecret)) {
            log.error("Site catalog publishing disabled: invalid independent configuration");
            return;
        }
        try {
            URI destination = URI.create(url);
            if (!secureDestination(destination)) throw new IllegalStateException("unsafe catalog destination");
            Snapshot snapshot = snapshotTransaction.execute(status -> snapshot());
            byte[] body = json.writeValueAsBytes(snapshot);
            if (body.length > MAX_BODY) throw new IllegalStateException("catalog snapshot exceeds byte limit");
            HttpRequest request = HttpRequest.newBuilder(destination).timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "application/json")
                    .header("X-Site-Catalog-Secret", secret)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            HttpResponse<Void> response = http.send(request, HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() / 100 != 2) {
                log.error("Site catalog snapshot was rejected: HTTP {}", response.statusCode());
            } else {
                log.info("Site catalog snapshot generation {} sent, {} products", snapshot.generation(), snapshot.count());
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            log.error("Site catalog snapshot interrupted");
        } catch (Exception ex) {
            log.error("Site catalog snapshot failed: {}", ex.getClass().getSimpleName());
        }
    }

    static boolean secureDestination(URI uri) {
        String host = uri.getHost();
        if (host == null || uri.getUserInfo() != null) return false;
        if ("https".equalsIgnoreCase(uri.getScheme())) return true;
        return "http".equalsIgnoreCase(uri.getScheme()) &&
                (host.equals("127.0.0.1") || host.equals("[::1]") || host.equals("::1"));
    }

    Snapshot snapshot() {
        entityManager.createNativeQuery("SET LOCAL lock_timeout = '5s'").executeUpdate();
        Object locked = entityManager.createNativeQuery(
                "SELECT singleton FROM site_catalog_publisher_lock WHERE singleton = true FOR UPDATE")
                .getSingleResult();
        if (!Boolean.TRUE.equals(locked)) throw new IllegalStateException("catalog publisher lock unavailable");
        long generation = ((Number) entityManager.createNativeQuery("SELECT nextval('site_catalog_generation')")
                .getSingleResult()).longValue();
        List<Product> rows = products.findAll(PageRequest.of(0, MAX_PRODUCTS + 1, Sort.by("id"))).getContent();
        if (rows.size() > MAX_PRODUCTS) throw new IllegalStateException("catalog exceeds product limit");
        List<Item> items = rows.stream().map(p -> new Item(p.getId(), p.getTitle(), p.getSku(), p.getColor(),
                p.getSizes() == null ? null : String.join(", ", Arrays.asList(p.getSizes())), p.isActive())).toList();
        return new Snapshot(generation, items.size(), items);
    }
}
