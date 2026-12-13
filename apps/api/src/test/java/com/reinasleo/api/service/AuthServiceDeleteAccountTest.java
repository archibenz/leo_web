package com.reinasleo.api.service;

import com.reinasleo.api.dto.DeleteAccountRequest;
import com.reinasleo.api.exception.InvalidCredentialsException;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.BotVisitRepository;
import com.reinasleo.api.repository.CartItemRepository;
import com.reinasleo.api.repository.CartRepository;
import com.reinasleo.api.repository.FavoriteRepository;
import com.reinasleo.api.repository.MarketplacePriceRepository;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.ProductInterestEventRepository;
import com.reinasleo.api.repository.ProductStockAlertRepository;
import com.reinasleo.api.repository.SiteEventRepository;
import com.reinasleo.api.repository.TelegramAuthTokenRepository;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import com.reinasleo.api.security.JwtService;
import com.reinasleo.api.service.storefront.ShopperPrices;
import com.reinasleo.api.service.storefront.VariantPriceCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AuthServiceDeleteAccountTest {

    @Mock private UserRepository userRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private JwtService jwtService;
    @Mock private VerificationService verificationService;
    @Mock private DeleteChallengeService deleteChallengeService;
    @Mock private CartItemRepository cartItemRepository;
    @Mock private CartRepository cartRepository;
    @Mock private FavoriteRepository favoriteRepository;
    @Mock private OrderRepository orderRepository;
    @Mock private VerificationCodeRepository verificationCodeRepository;
    @Mock private ProductInterestEventRepository productInterestEventRepository;
    @Mock private SiteEventRepository siteEventRepository;
    @Mock private ProductStockAlertRepository productStockAlertRepository;
    @Mock private TelegramAuthTokenRepository telegramAuthTokenRepository;
    @Mock private TelegramDeleteChallengeRepository telegramDeleteChallengeRepository;
    @Mock private BotVisitRepository botVisitRepository;

    private AuthService authService;

    @BeforeEach
    void setUp() {
        authService = new AuthService(
                userRepository,
                passwordEncoder,
                jwtService,
                verificationService,
                deleteChallengeService,
                cartItemRepository,
                cartRepository,
                favoriteRepository,
                orderRepository,
                verificationCodeRepository,
                productInterestEventRepository,
                siteEventRepository,
                new ShopperPrices(Mockito.mock(MarketplacePriceRepository.class), new VariantPriceCalculator()),
                productStockAlertRepository,
                telegramAuthTokenRepository,
                telegramDeleteChallengeRepository,
                botVisitRepository
        );
    }

    private static User withId(User user, UUID id) {
        try {
            var field = User.class.getDeclaredField("id");
            field.setAccessible(true);
            field.set(user, id);
        } catch (Exception ignored) {}
        return user;
    }

    @Test
    void deleteAccount_emailAndTelegramUser_cleansAll152FzTablesWithOriginalIdentifiers() {
        UUID userId = UUID.randomUUID();
        User user = withId(new User(" Alice@Example.com ", "Alice", "Smith",
                "hashed-pw", LocalDate.of(1990, 1, 1), true, true), userId);
        user.setTelegramId(777123L);

        when(passwordEncoder.matches("correct-pw", "hashed-pw")).thenReturn(true);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        authService.deleteAccount(user, new DeleteAccountRequest("correct-pw", "DELETE"));

        assertThat(user.getEmail()).isEqualTo("deleted-" + userId + "@deleted.local");
        assertThat(user.getTelegramId()).isNull();

        verify(cartItemRepository).deleteAllByUserId(userId);
        verify(favoriteRepository).deleteAllByUserId(userId);
        verify(cartRepository).deleteByUserId(userId);
        verify(siteEventRepository).clearUserId(userId);
        verify(productInterestEventRepository).clearUserId(userId);
        verify(productStockAlertRepository).deleteByUserId(userId);
        verify(telegramAuthTokenRepository).deleteByUserId(userId);
        verify(telegramAuthTokenRepository).deleteByTelegramId(777123L);
        verify(telegramDeleteChallengeRepository).deleteByTelegramId(777123L);
        verify(botVisitRepository).deleteByTelegramId(777123L);
        verify(verificationCodeRepository).deleteByEmailIgnoreCase("alice@example.com");
    }

    @Test
    void deleteAccount_emailOnlyUser_skipsTelegramIdCleanups() {
        UUID userId = UUID.randomUUID();
        User user = withId(new User("bob@example.com", "Bob", null,
                "hashed-pw", LocalDate.of(1992, 5, 5), false, true), userId);

        when(passwordEncoder.matches("correct-pw", "hashed-pw")).thenReturn(true);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        authService.deleteAccount(user, new DeleteAccountRequest("correct-pw", "DELETE"));

        verify(siteEventRepository).clearUserId(userId);
        verify(productInterestEventRepository).clearUserId(userId);
        verify(productStockAlertRepository).deleteByUserId(userId);
        verify(telegramAuthTokenRepository).deleteByUserId(userId);
        verify(telegramAuthTokenRepository, never()).deleteByTelegramId(any());
        verifyNoInteractions(telegramDeleteChallengeRepository);
        verifyNoInteractions(botVisitRepository);
        verify(verificationCodeRepository).deleteByEmailIgnoreCase("bob@example.com");
    }

    @Test
    void deleteAccount_telegramOnlyUser_skipsEmailVerificationCodeCleanup() {
        UUID userId = UUID.randomUUID();
        User user = withId(new User(998877L, "+79001112233", "TgUser"), userId);

        when(deleteChallengeService.consumeCode(998877L, "654321")).thenReturn(true);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        authService.deleteAccount(user, new DeleteAccountRequest("654321", "DELETE"));

        verify(siteEventRepository).clearUserId(userId);
        verify(productInterestEventRepository).clearUserId(userId);
        verify(productStockAlertRepository).deleteByUserId(userId);
        verify(telegramAuthTokenRepository).deleteByUserId(userId);
        verify(telegramAuthTokenRepository).deleteByTelegramId(998877L);
        verify(telegramDeleteChallengeRepository).deleteByTelegramId(998877L);
        verify(botVisitRepository).deleteByTelegramId(998877L);
        verifyNoInteractions(verificationCodeRepository);
    }

    @Test
    void deleteAccount_invalidCredential_performsNoCleanups() {
        UUID userId = UUID.randomUUID();
        User user = withId(new User("alice@example.com", "Alice", null,
                "hashed-pw", null, false, true), userId);
        user.setTelegramId(123456L);
        when(passwordEncoder.matches("wrong", "hashed-pw")).thenReturn(false);

        assertThatThrownBy(() -> authService.deleteAccount(user, new DeleteAccountRequest("wrong", "DELETE")))
                .isInstanceOf(InvalidCredentialsException.class);

        verifyNoInteractions(
                cartItemRepository,
                favoriteRepository,
                cartRepository,
                siteEventRepository,
                productInterestEventRepository,
                productStockAlertRepository,
                telegramAuthTokenRepository,
                telegramDeleteChallengeRepository,
                botVisitRepository,
                verificationCodeRepository
        );
    }
}
