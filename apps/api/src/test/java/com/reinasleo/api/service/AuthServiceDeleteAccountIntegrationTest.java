package com.reinasleo.api.service;

import com.reinasleo.api.dto.DeleteAccountRequest;
import com.reinasleo.api.model.BotVisit;
import com.reinasleo.api.model.Product;
import com.reinasleo.api.model.ProductInterestEvent;
import com.reinasleo.api.model.ProductStockAlert;
import com.reinasleo.api.model.SiteEvent;
import com.reinasleo.api.model.TelegramAuthToken;
import com.reinasleo.api.model.TelegramDeleteChallenge;
import com.reinasleo.api.model.User;
import com.reinasleo.api.model.VerificationCode;
import com.reinasleo.api.repository.BotVisitRepository;
import com.reinasleo.api.repository.ProductInterestEventRepository;
import com.reinasleo.api.repository.ProductRepository;
import com.reinasleo.api.repository.ProductStockAlertRepository;
import com.reinasleo.api.repository.SiteEventRepository;
import com.reinasleo.api.repository.TelegramAuthTokenRepository;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@Transactional
@ActiveProfiles("test")
class AuthServiceDeleteAccountIntegrationTest {

    @Autowired private AuthService authService;
    @Autowired private UserRepository userRepository;
    @Autowired private ProductRepository productRepository;
    @Autowired private ProductInterestEventRepository productInterestEventRepository;
    @Autowired private ProductStockAlertRepository productStockAlertRepository;
    @Autowired private TelegramAuthTokenRepository telegramAuthTokenRepository;
    @Autowired private TelegramDeleteChallengeRepository telegramDeleteChallengeRepository;
    @Autowired private BotVisitRepository botVisitRepository;
    @Autowired private VerificationCodeRepository verificationCodeRepository;
    @Autowired private SiteEventRepository siteEventRepository;
    @Autowired private PasswordEncoder passwordEncoder;

    @Test
    void deleteAccount_removesAndDetachesAll152FzUserDataAcrossRepositories() {
        long targetTg = 555000111L;
        long otherTg = 555000222L;

        User target = new User("gdpr-target@example.com", "Target", "User",
                passwordEncoder.encode("Sup3rSecret!"), LocalDate.of(1991, 2, 3), false, true);
        target.setTelegramId(targetTg);
        target = userRepository.save(target);

        User other = new User("gdpr-other@example.com", "Other", "User",
                passwordEncoder.encode("Sup3rSecret!"), LocalDate.of(1991, 2, 3), false, true);
        other.setTelegramId(otherTg);
        other = userRepository.save(other);

        Product product = new Product();
        product.setId("gdpr-prod-1");
        product.setTitle("Test Dress");
        product.setPrice(new BigDecimal("10000"));
        product.setActive(true);
        product = productRepository.save(product);

        ProductInterestEvent targetPie = productInterestEventRepository.save(
                new ProductInterestEvent(target, product, "add_to_cart"));
        ProductInterestEvent otherPie = productInterestEventRepository.save(
                new ProductInterestEvent(other, product, "add_to_cart"));

        ProductStockAlert targetAlert = productStockAlertRepository.save(
                new ProductStockAlert(target.getId(), product.getId()));
        ProductStockAlert otherAlert = productStockAlertRepository.save(
                new ProductStockAlert(other.getId(), product.getId()));

        TelegramAuthToken boundToken = new TelegramAuthToken(
                "tok-bound-" + target.getId(), 999999L, Instant.now().plus(1, ChronoUnit.HOURS));
        boundToken.setUser(target);
        telegramAuthTokenRepository.save(boundToken);

        TelegramAuthToken unboundTgToken = new TelegramAuthToken(
                "tok-tg-" + target.getId(), targetTg, Instant.now().plus(1, ChronoUnit.HOURS));
        telegramAuthTokenRepository.save(unboundTgToken);

        TelegramAuthToken otherToken = new TelegramAuthToken(
                "tok-other-" + other.getId(), otherTg, Instant.now().plus(1, ChronoUnit.HOURS));
        otherToken.setUser(other);
        telegramAuthTokenRepository.save(otherToken);

        telegramDeleteChallengeRepository.save(new TelegramDeleteChallenge(
                targetTg, "a".repeat(64), Instant.now().plus(15, ChronoUnit.MINUTES)));
        telegramDeleteChallengeRepository.save(new TelegramDeleteChallenge(
                otherTg, "b".repeat(64), Instant.now().plus(15, ChronoUnit.MINUTES)));

        BotVisit targetVisit = botVisitRepository.save(new BotVisit(targetTg, "tg_target", "T", "U", "ru", "organic"));
        BotVisit otherVisit = botVisitRepository.save(new BotVisit(otherTg, "tg_other", "O", "U", "ru", "organic"));

        VerificationCode targetCodeLower = verificationCodeRepository.save(new VerificationCode(
                "gdpr-target@example.com", "c".repeat(64), Instant.now().plus(10, ChronoUnit.MINUTES)));
        VerificationCode targetCodeMixed = verificationCodeRepository.save(new VerificationCode(
                "GDPR-Target@Example.com", "d".repeat(64), Instant.now().plus(10, ChronoUnit.MINUTES)));
        VerificationCode otherCode = verificationCodeRepository.save(new VerificationCode(
                "gdpr-other@example.com", "e".repeat(64), Instant.now().plus(10, ChronoUnit.MINUTES)));

        SiteEvent targetSiteEvent = new SiteEvent();
        targetSiteEvent.setEventType("add_to_cart");
        targetSiteEvent.setUserId(target.getId());
        targetSiteEvent = siteEventRepository.save(targetSiteEvent);

        authService.deleteAccount(target, new DeleteAccountRequest("Sup3rSecret!", "DELETE"));

        assertThat(productInterestEventRepository.findById(targetPie.getId()).orElseThrow().getUser()).isNull();
        assertThat(productInterestEventRepository.findById(otherPie.getId()).orElseThrow().getUser().getId())
                .isEqualTo(other.getId());

        assertThat(siteEventRepository.findById(targetSiteEvent.getId()).orElseThrow().getUserId()).isNull();

        assertThat(productStockAlertRepository.existsById(targetAlert.getId())).isFalse();
        assertThat(productStockAlertRepository.existsById(otherAlert.getId())).isTrue();

        assertThat(telegramAuthTokenRepository.existsById(boundToken.getToken())).isFalse();
        assertThat(telegramAuthTokenRepository.existsById(unboundTgToken.getToken())).isFalse();
        assertThat(telegramAuthTokenRepository.existsById(otherToken.getToken())).isTrue();

        assertThat(telegramDeleteChallengeRepository.existsById(targetTg)).isFalse();
        assertThat(telegramDeleteChallengeRepository.existsById(otherTg)).isTrue();

        assertThat(botVisitRepository.existsById(targetVisit.getId())).isFalse();
        assertThat(botVisitRepository.existsById(otherVisit.getId())).isTrue();

        assertThat(verificationCodeRepository.existsById(targetCodeLower.getId())).isFalse();
        assertThat(verificationCodeRepository.existsById(targetCodeMixed.getId())).isFalse();
        assertThat(verificationCodeRepository.existsById(otherCode.getId())).isTrue();
    }
}
