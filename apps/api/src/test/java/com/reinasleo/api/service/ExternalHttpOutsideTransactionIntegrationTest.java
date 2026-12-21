package com.reinasleo.api.service;

import com.reinasleo.api.exception.EmailDeliveryException;
import com.reinasleo.api.exception.InvalidVerificationCodeException;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductModel;
import com.reinasleo.api.model.ProductStockAlert;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.ProductModelRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.ProductStockAlertRepository;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@SpringBootTest
@ActiveProfiles("test")
class ExternalHttpOutsideTransactionIntegrationTest {

    @Autowired private VerificationService verificationService;
    @Autowired private AuthService authService;
    @Autowired private AdminProductService adminProductService;
    @Autowired private VerificationCodeRepository verificationCodeRepository;
    @Autowired private TelegramDeleteChallengeRepository deleteChallengeRepository;
    @Autowired private ProductStockAlertRepository alertRepository;
    @Autowired private ProductRepository productRepository;
    @Autowired private ProductModelRepository productModelRepository;
    @Autowired private UserRepository userRepository;

    @MockitoBean private EmailService emailService;
    @MockitoBean private TelegramNotifier telegramNotifier;

    @AfterEach
    void tearDown() {
        alertRepository.deleteAll();
        verificationCodeRepository.deleteAll();
        deleteChallengeRepository.deleteAll();
        productRepository.findById("wb-ext-1").ifPresent(productRepository::delete);
        productModelRepository.findBySlug("ext-silk-dress").ifPresent(productModelRepository::delete);
        userRepository.deleteAll();
    }

    @Test
    void verificationSendCode_runsEmailOutsideTransaction_andRevokesOnFailure() {
        String email = "outside-tx@example.com";
        AtomicBoolean txActiveDuringEmail = new AtomicBoolean(true);
        AtomicReference<String> capturedCode = new AtomicReference<>();

        when(emailService.sendVerificationCode(eq(email), anyString())).thenAnswer(inv -> {
            txActiveDuringEmail.set(TransactionSynchronizationManager.isActualTransactionActive());
            capturedCode.set(inv.getArgument(1));
            throw new EmailDeliveryException("Resend unavailable");
        });

        assertThatThrownBy(() -> verificationService.sendCode(email))
                .isInstanceOf(EmailDeliveryException.class);

        assertThat(txActiveDuringEmail.get())
                .as("EmailService HTTP call must happen outside any DB transaction")
                .isFalse();
        assertThat(verificationCodeRepository.findTopByEmailAndUsedFalseOrderByCreatedAtDesc(email)).isEmpty();
        assertThatThrownBy(() -> verificationService.verifyCode(email, capturedCode.get()))
                .isInstanceOf(InvalidVerificationCodeException.class);
    }

    @Test
    void issueDeleteChallenge_runsTelegramOutsideTransaction_andCompensatesOnFailure() {
        User tgUser = userRepository.save(new User(55443322L, "+79001234567", "Dana"));
        AtomicBoolean txActiveDuringTelegram = new AtomicBoolean(true);

        when(telegramNotifier.sendDeleteChallenge(eq(55443322L), anyString())).thenAnswer(inv -> {
            txActiveDuringTelegram.set(TransactionSynchronizationManager.isActualTransactionActive());
            return false;
        });

        authService.issueDeleteChallenge(tgUser);

        assertThat(txActiveDuringTelegram.get())
                .as("TelegramNotifier HTTP call must happen outside any DB transaction")
                .isFalse();
        assertThat(deleteChallengeRepository.findByTelegramId(55443322L)).isEmpty();
    }

    @Test
    void backInStock_runsTelegramOutsideTransaction_sendsSlugUrl_andPreservesFailedAlerts() {
        ProductModel model = new ProductModel();
        model.setModelKey(99001);
        model.setSlug("ext-silk-dress");
        model.setNameRu("Шёлковое платье");
        model.setNameEn("Silk Dress");
        model.setCategory("dresses");
        model.setDescRu("о");
        model.setDescEn("d");
        model.setCompositionRu("ш");
        model.setCompositionEn("s");
        model.setCareRu("у");
        model.setCareEn("c");
        model.setImage("/images/white/dress.jpg");
        UUID modelId = productModelRepository.save(model).getId();

        Product p = new Product();
        p.setId("wb-ext-1");
        p.setModelId(modelId);
        p.setTitle("Silk Dress");
        p.setPrice(new BigDecimal("20000"));
        p.setStockQuantity(0);
        p.setActive(true);
        productRepository.save(p);

        User okUser = new User("ok-alert@example.com", "Ok", null, "h", LocalDate.of(1990, 1, 1), false, true);
        okUser.setTelegramId(1001L);
        okUser = userRepository.save(okUser);

        User failUser = new User("fail-alert@example.com", "Fail", null, "h", LocalDate.of(1990, 1, 1), false, true);
        failUser.setTelegramId(2002L);
        failUser = userRepository.save(failUser);

        User unlinkedUser = userRepository.save(
                new User("unlinked-alert@example.com", "Unlinked", null, "h", LocalDate.of(1990, 1, 1), false, true));

        ProductStockAlert okAlert = alertRepository.save(new ProductStockAlert(okUser.getId(), "wb-ext-1"));
        ProductStockAlert failAlert = alertRepository.save(new ProductStockAlert(failUser.getId(), "wb-ext-1"));
        ProductStockAlert unlinkedAlert = alertRepository.save(new ProductStockAlert(unlinkedUser.getId(), "wb-ext-1"));

        AtomicBoolean txActiveDuringTelegram = new AtomicBoolean(true);
        when(telegramNotifier.sendBackInStock(anyLong(), eq("Silk Dress"), anyString())).thenAnswer(inv -> {
            txActiveDuringTelegram.set(TransactionSynchronizationManager.isActualTransactionActive());
            Long tgId = inv.getArgument(0);
            String url = inv.getArgument(2);
            assertThat(url).isEqualTo("https://reinasleo.com/ru/product/ext-silk-dress");
            return Long.valueOf(1001L).equals(tgId);
        });

        adminProductService.updateStock("wb-ext-1", 4);

        assertThat(txActiveDuringTelegram.get())
                .as("Back-in-stock Telegram HTTP call must happen outside any DB transaction")
                .isFalse();
        assertThat(alertRepository.findById(okAlert.getId())).isEmpty();
        assertThat(alertRepository.findById(failAlert.getId())).isPresent();
        assertThat(alertRepository.findById(unlinkedAlert.getId())).isPresent();
    }
}
