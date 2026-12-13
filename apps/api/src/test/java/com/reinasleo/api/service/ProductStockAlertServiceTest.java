package com.reinasleo.api.service;

import com.reinasleo.api.event.BackInStockEvent;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.ProductStockAlert;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.ProductStockAlertRepository;
import com.reinasleo.api.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.lang.reflect.Field;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ProductStockAlertServiceTest {

    @Mock private ProductStockAlertRepository alertRepository;
    @Mock private ProductRepository productRepository;
    @Mock private ProductModelRepository productModelRepository;
    @Mock private UserRepository userRepository;
    @Mock private TelegramNotifier telegramNotifier;

    private ProductStockAlertService service;

    @BeforeEach
    void setUp() throws Exception {
        service = new ProductStockAlertService(
                alertRepository, productRepository, productModelRepository, userRepository, telegramNotifier);
        Field f = ProductStockAlertService.class.getDeclaredField("publicBaseUrl");
        f.setAccessible(true);
        f.set(service, "https://reinasleo.com");
    }

    private Product activeProduct(String id) {
        Product p = new Product();
        p.setId(id);
        p.setActive(true);
        return p;
    }

    private User userWithTelegram(Long telegramId) {
        User user = new User("test@example.com", "Test", "User", "hash", null, false, true);
        user.setTelegramId(telegramId);
        return user;
    }

    private static ProductStockAlert alertWithId(UUID alertId, UUID userId, String productId) throws Exception {
        ProductStockAlert alert = new ProductStockAlert(userId, productId);
        Field idField = ProductStockAlert.class.getDeclaredField("id");
        idField.setAccessible(true);
        idField.set(alert, alertId);
        return alert;
    }

    // ----- subscribe -----

    @Test
    void subscribe_newAlert_savesAndReportsTelegramLinked() {
        when(productRepository.findById("p1")).thenReturn(Optional.of(activeProduct("p1")));
        when(alertRepository.existsByUserIdAndProductId(any(), eq("p1"))).thenReturn(false);

        var response = service.subscribe(userWithTelegram(111L), "p1");

        verify(alertRepository).save(any(ProductStockAlert.class));
        assertThat(response.productId()).isEqualTo("p1");
        assertThat(response.subscribed()).isTrue();
        assertThat(response.telegramLinked()).isTrue();
    }

    @Test
    void subscribe_secondCall_isIdempotent() {
        when(productRepository.findById("p1")).thenReturn(Optional.of(activeProduct("p1")));
        when(alertRepository.existsByUserIdAndProductId(any(), eq("p1")))
                .thenReturn(false)
                .thenReturn(true);

        User user = userWithTelegram(null);
        service.subscribe(user, "p1");
        var response = service.subscribe(user, "p1");

        verify(alertRepository, times(1)).save(any(ProductStockAlert.class));
        assertThat(response.subscribed()).isTrue();
        assertThat(response.telegramLinked()).isFalse();
    }

    @Test
    void subscribe_unknownProduct_throws404() {
        when(productRepository.findById("ghost")).thenReturn(Optional.empty());

        ResponseStatusException ex = catchThrowableOfType(
                () -> service.subscribe(userWithTelegram(111L), "ghost"),
                ResponseStatusException.class);

        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        verify(alertRepository, never()).save(any());
    }

    @Test
    void subscribe_inactiveProduct_throws404() {
        Product inactive = activeProduct("p1");
        inactive.setActive(false);
        when(productRepository.findById("p1")).thenReturn(Optional.of(inactive));

        ResponseStatusException ex = catchThrowableOfType(
                () -> service.subscribe(userWithTelegram(111L), "p1"),
                ResponseStatusException.class);

        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        verify(alertRepository, never()).save(any());
    }

    // ----- onBackInStock -----

    @Test
    void onBackInStock_usesCanonicalModelSlugUrlAndDeletesOnlySucceededAlerts() throws Exception {
        UUID linkedAlertId = UUID.randomUUID();
        UUID failedAlertId = UUID.randomUUID();
        UUID unlinkedAlertId = UUID.randomUUID();
        UUID linkedUserId = UUID.randomUUID();
        UUID failedUserId = UUID.randomUUID();
        UUID unlinkedUserId = UUID.randomUUID();

        when(alertRepository.findByProductId("wb-1")).thenReturn(List.of(
                alertWithId(linkedAlertId, linkedUserId, "wb-1"),
                alertWithId(failedAlertId, failedUserId, "wb-1"),
                alertWithId(unlinkedAlertId, unlinkedUserId, "wb-1")));
        when(userRepository.findActiveById(linkedUserId))
                .thenReturn(Optional.of(userWithTelegram(111L)));
        when(userRepository.findActiveById(failedUserId))
                .thenReturn(Optional.of(userWithTelegram(222L)));
        when(userRepository.findActiveById(unlinkedUserId))
                .thenReturn(Optional.of(userWithTelegram(null)));

        when(telegramNotifier.sendBackInStock(
                111L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress"))
                .thenReturn(true);
        when(telegramNotifier.sendBackInStock(
                222L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress"))
                .thenReturn(false);

        service.onBackInStock(new BackInStockEvent("wb-1", "Silk Dress", "silk-dress"));

        verify(telegramNotifier).sendBackInStock(
                111L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress");
        verify(telegramNotifier).sendBackInStock(
                222L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress");
        verify(telegramNotifier, times(2)).sendBackInStock(any(), any(), any());
        verify(alertRepository).deleteAllByIdInBatch(List.of(linkedAlertId));
        verify(alertRepository, never()).deleteByProductId(any());
    }

    @Test
    void onBackInStock_resolvesModelSlugFromRepositoriesWhenEventSlugIsNull() throws Exception {
        UUID alertId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID modelId = UUID.randomUUID();
        Product variant = activeProduct("wb-9");
        variant.setModelId(modelId);
        ProductModel model = new ProductModel();
        model.setSlug("velvet-coat");

        when(alertRepository.findByProductId("wb-9")).thenReturn(List.of(
                alertWithId(alertId, userId, "wb-9")));
        when(productRepository.findById("wb-9")).thenReturn(Optional.of(variant));
        when(productModelRepository.findById(modelId)).thenReturn(Optional.of(model));
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(userWithTelegram(111L)));
        when(telegramNotifier.sendBackInStock(
                111L, "Velvet Coat", "https://reinasleo.com/ru/product/velvet-coat"))
                .thenReturn(true);

        service.onBackInStock(new BackInStockEvent("wb-9", "Velvet Coat"));

        verify(telegramNotifier).sendBackInStock(
                111L, "Velvet Coat", "https://reinasleo.com/ru/product/velvet-coat");
        verify(alertRepository).deleteAllByIdInBatch(List.of(alertId));
    }

    @Test
    void onBackInStock_missingModelSlugFallsBackToShop_neverVariantId() throws Exception {
        UUID alertId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        Product standalone = activeProduct("wb-orphan");
        standalone.setModelId(null);

        when(alertRepository.findByProductId("wb-orphan")).thenReturn(List.of(
                alertWithId(alertId, userId, "wb-orphan")));
        when(productRepository.findById("wb-orphan")).thenReturn(Optional.of(standalone));
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(userWithTelegram(111L)));
        when(telegramNotifier.sendBackInStock(
                111L, "Orphan Dress", "https://reinasleo.com/ru/shop"))
                .thenReturn(true);

        service.onBackInStock(new BackInStockEvent("wb-orphan", "Orphan Dress"));

        verify(telegramNotifier).sendBackInStock(
                111L, "Orphan Dress", "https://reinasleo.com/ru/shop");
        verify(alertRepository).deleteAllByIdInBatch(List.of(alertId));
    }

    @Test
    void onBackInStock_whenAllDeliveriesFail_deletesNothing() throws Exception {
        UUID alertId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        when(alertRepository.findByProductId("p1")).thenReturn(List.of(
                alertWithId(alertId, userId, "p1")));
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(userWithTelegram(111L)));
        when(telegramNotifier.sendBackInStock(any(), any(), any())).thenReturn(false);

        service.onBackInStock(new BackInStockEvent("p1", "Silk Dress", "silk-dress"));

        verify(alertRepository, never()).deleteAllByIdInBatch(anyList());
        verify(alertRepository, never()).deleteByProductId(any());
    }

    @Test
    void onBackInStock_noAlerts_doesNothing() {
        when(alertRepository.findByProductId("p1")).thenReturn(List.of());

        service.onBackInStock(new BackInStockEvent("p1", "Silk Dress"));

        verify(telegramNotifier, never()).sendBackInStock(any(), any(), any());
        verify(alertRepository, never()).deleteAllByIdInBatch(anyList());
        verify(alertRepository, never()).deleteByProductId(any());
    }

    @Test
    void onBackInStock_invalidBaseUrlAndUnsafeSlug_fallBackSafely() throws Exception {
        Field f = ProductStockAlertService.class.getDeclaredField("publicBaseUrl");
        f.setAccessible(true);
        f.set(service, "javascript:alert(1)");

        UUID alertId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        when(alertRepository.findByProductId("p1")).thenReturn(List.of(alertWithId(alertId, userId, "p1")));
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(userWithTelegram(111L)));
        when(telegramNotifier.sendBackInStock(111L, "Silk Dress", "https://reinasleo.com/ru/shop"))
                .thenReturn(true);

        service.onBackInStock(new BackInStockEvent("p1", "Silk Dress", "../evil/slug"));

        verify(telegramNotifier).sendBackInStock(111L, "Silk Dress", "https://reinasleo.com/ru/shop");
        verify(alertRepository).deleteAllByIdInBatch(List.of(alertId));
    }

    @Test
    void onBackInStock_trimsBaseUrlWhitespaceAndTrailingSlashes() throws Exception {
        Field f = ProductStockAlertService.class.getDeclaredField("publicBaseUrl");
        f.setAccessible(true);
        f.set(service, "  https://reinasleo.com///  ");

        UUID alertId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        when(alertRepository.findByProductId("p1")).thenReturn(List.of(alertWithId(alertId, userId, "p1")));
        when(userRepository.findActiveById(userId)).thenReturn(Optional.of(userWithTelegram(111L)));
        when(telegramNotifier.sendBackInStock(111L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress"))
                .thenReturn(true);

        service.onBackInStock(new BackInStockEvent("p1", "Silk Dress", " silk-dress "));

        verify(telegramNotifier).sendBackInStock(111L, "Silk Dress", "https://reinasleo.com/ru/product/silk-dress");
    }
}
