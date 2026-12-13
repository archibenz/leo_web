package com.reinasleo.api.service;

import com.reinasleo.api.dto.AccountExportResponse;
import com.reinasleo.api.dto.CartExportDto;
import com.reinasleo.api.dto.CartItemExportDto;
import com.reinasleo.api.dto.DeleteAccountRequest;
import com.reinasleo.api.dto.FavoriteExportDto;
import com.reinasleo.api.dto.LinkEmailRequest;
import com.reinasleo.api.dto.LoginRequest;
import com.reinasleo.api.dto.LoginResponse;
import com.reinasleo.api.dto.NewsletterPreferencesRequest;
import com.reinasleo.api.dto.OrderExportDto;
import com.reinasleo.api.dto.OrderItemExportDto;
import com.reinasleo.api.dto.ProductInterestEventExportDto;
import com.reinasleo.api.dto.RegisterRequest;
import com.reinasleo.api.dto.SiteEventExportDto;
import com.reinasleo.api.dto.UserExportDto;
import com.reinasleo.api.exception.BadRequestException;
import com.reinasleo.api.exception.ConflictException;
import com.reinasleo.api.exception.EmailAlreadyExistsException;
import com.reinasleo.api.exception.InvalidCredentialsException;
import com.reinasleo.api.model.Cart;
import com.reinasleo.api.model.Favorite;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.BotVisitRepository;
import com.reinasleo.api.repository.CartItemRepository;
import com.reinasleo.api.repository.CartRepository;
import com.reinasleo.api.repository.FavoriteRepository;
import com.reinasleo.api.repository.OrderRepository;
import com.reinasleo.api.repository.ProductInterestEventRepository;
import com.reinasleo.api.repository.ProductStockAlertRepository;
import com.reinasleo.api.repository.SiteEventRepository;
import com.reinasleo.api.repository.TelegramAuthTokenRepository;
import com.reinasleo.api.repository.TelegramDeleteChallengeRepository;
import com.reinasleo.api.service.storefront.ShopperPrices;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.repository.VerificationCodeRepository;
import com.reinasleo.api.security.JwtService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Collections;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

@Service
public class AuthService {

    // A syntactically valid bcrypt hash of a random throwaway string — burned
    // on unknown-email logins so both branches cost one bcrypt verify.
    private static final String DUMMY_BCRYPT_HASH =
            "$2a$10$7EqJtq98hPqEX7fNZaFWoOhi5B0aN1P1L0YhVYQvW9pXKcGkzOEyu";

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private static final String DELETE_CONFIRMATION_TOKEN = "DELETE";

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final VerificationService verificationService;
    private final DeleteChallengeService deleteChallengeService;
    private final CartItemRepository cartItemRepository;
    private final CartRepository cartRepository;
    private final FavoriteRepository favoriteRepository;
    private final OrderRepository orderRepository;
    private final VerificationCodeRepository verificationCodeRepository;
    private final ProductInterestEventRepository productInterestEventRepository;
    private final SiteEventRepository siteEventRepository;
    private final ShopperPrices shopperPrices;
    private final ProductStockAlertRepository productStockAlertRepository;
    private final TelegramAuthTokenRepository telegramAuthTokenRepository;
    private final TelegramDeleteChallengeRepository telegramDeleteChallengeRepository;
    private final BotVisitRepository botVisitRepository;

    @Autowired
    public AuthService(UserRepository userRepository, PasswordEncoder passwordEncoder,
                       JwtService jwtService, VerificationService verificationService,
                       DeleteChallengeService deleteChallengeService,
                       CartItemRepository cartItemRepository,
                       CartRepository cartRepository,
                       FavoriteRepository favoriteRepository,
                       OrderRepository orderRepository,
                       VerificationCodeRepository verificationCodeRepository,
                       ProductInterestEventRepository productInterestEventRepository,
                       SiteEventRepository siteEventRepository,
                       ShopperPrices shopperPrices,
                       ProductStockAlertRepository productStockAlertRepository,
                       TelegramAuthTokenRepository telegramAuthTokenRepository,
                       TelegramDeleteChallengeRepository telegramDeleteChallengeRepository,
                       BotVisitRepository botVisitRepository) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.verificationService = verificationService;
        this.deleteChallengeService = deleteChallengeService;
        this.cartItemRepository = cartItemRepository;
        this.cartRepository = cartRepository;
        this.favoriteRepository = favoriteRepository;
        this.orderRepository = orderRepository;
        this.verificationCodeRepository = verificationCodeRepository;
        this.productInterestEventRepository = productInterestEventRepository;
        this.siteEventRepository = siteEventRepository;
        this.shopperPrices = shopperPrices;
        this.productStockAlertRepository = productStockAlertRepository;
        this.telegramAuthTokenRepository = telegramAuthTokenRepository;
        this.telegramDeleteChallengeRepository = telegramDeleteChallengeRepository;
        this.botVisitRepository = botVisitRepository;
    }

    public AuthService(UserRepository userRepository, PasswordEncoder passwordEncoder,
                       JwtService jwtService, VerificationService verificationService,
                       DeleteChallengeService deleteChallengeService,
                       CartItemRepository cartItemRepository,
                       CartRepository cartRepository,
                       FavoriteRepository favoriteRepository,
                       OrderRepository orderRepository,
                       VerificationCodeRepository verificationCodeRepository,
                       ProductInterestEventRepository productInterestEventRepository,
                       SiteEventRepository siteEventRepository,
                       ShopperPrices shopperPrices) {
        this(userRepository, passwordEncoder, jwtService, verificationService, deleteChallengeService,
                cartItemRepository, cartRepository, favoriteRepository, orderRepository,
                verificationCodeRepository, productInterestEventRepository, siteEventRepository,
                shopperPrices, null, null, null, null);
    }

    public void issueDeleteChallenge(User user) {
        if (user == null) {
            throw new InvalidCredentialsException();
        }
        if (user.getTelegramId() == null) {
            throw new ConflictException("challenge_not_supported");
        }
        deleteChallengeService.issueChallenge(user.getTelegramId());
    }

    @Transactional
    public LoginResponse register(RegisterRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase();

        // Verify email code
        verificationService.verifyCode(normalizedEmail, request.code());

        // Check email uniqueness
        userRepository.findByEmailIgnoreCase(normalizedEmail).ifPresent(existing -> {
            throw new EmailAlreadyExistsException(normalizedEmail);
        });

        if (request.privacyAccepted() == null || !request.privacyAccepted()) {
            throw new BadRequestException("privacy_required");
        }

        String hash = passwordEncoder.encode(request.password());
        User user = new User(
                normalizedEmail,
                request.firstName().trim(),
                request.surname() != null ? request.surname().trim() : null,
                hash,
                request.dateOfBirth(),
                request.newsletter(),
                request.privacyAccepted()
        );
        user.setNewsletterPromos(request.newsletterPromos());
        user.setNewsletterCollections(request.newsletterCollections());
        user.setNewsletterProjects(request.newsletterProjects());

        User saved = userRepository.save(user);

        String token = jwtService.generateToken(saved.getId(), saved.getEmail());
        return new LoginResponse(token, saved.getId(), saved.getEmail(), saved.getName(), saved.getSurname(), saved.getRole());
    }

    /**
     * Bind an email to a Telegram-registered user after verifying ownership.
     *
     * <p>Wraps the verify-code consumption AND the user mutation in one
     * {@code @Transactional} boundary so a unique-constraint violation on
     * email rolls back the code consumption — preventing the user from
     * permanently losing their verification code on a race-loss.</p>
     */
    @Transactional
    public User linkEmail(User user, LinkEmailRequest request) {
        if (user.getEmail() != null && !user.getEmail().isBlank()) {
            throw new ConflictException("email_already_linked");
        }
        String normalizedEmail = request.email().trim().toLowerCase();
        verificationService.verifyCode(normalizedEmail, request.code());
        userRepository.findByEmailIgnoreCase(normalizedEmail).ifPresent(existing -> {
            throw new EmailAlreadyExistsException(normalizedEmail);
        });
        user.setEmail(normalizedEmail);
        return userRepository.save(user);
    }

    /**
     * Update marketing-preference flags on the authenticated user.
     * Wrapped in {@code @Transactional} so all three flag writes either
     * persist together or roll back together.
     */
    @Transactional
    public User updateNewsletterPreferences(User user, NewsletterPreferencesRequest request) {
        user.setNewsletterPromos(request.promos());
        user.setNewsletterCollections(request.collections());
        user.setNewsletterProjects(request.projects());
        return userRepository.save(user);
    }

    @Transactional(readOnly = true)
    public LoginResponse login(LoginRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase();

        User user = userRepository.findByEmailIgnoreCase(normalizedEmail).orElse(null);

        if (user == null) {
            // Unknown email costs the same as a wrong password — no timing
            // oracle for enumeration.
            passwordEncoder.matches(request.password(), DUMMY_BCRYPT_HASH);
            throw new InvalidCredentialsException();
        }

        if (user.getPasswordHash() == null || !passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new InvalidCredentialsException();
        }

        String token = jwtService.generateToken(user.getId(), user.getEmail());
        return new LoginResponse(token, user.getId(), user.getEmail(), user.getName(), user.getSurname(), user.getRole());
    }

    /**
     * R1 + R8: soft-delete user (GDPR Art.17 / 152-ФЗ).
     *
     * <p>Anonymizes PII in-place, sets {@code deleted_at}, keeps the row so
     * {@code orders} retain referential integrity for legal/accounting
     * (V19 enforces ON DELETE RESTRICT). After this call:</p>
     * <ul>
     *   <li>email is reassigned to {@code deleted-<uuid>@deleted.local} (preserves unique index);</li>
     *   <li>name/surname/phone/dateOfBirth/passwordHash/telegramId become NULL;</li>
     *   <li>name is set to "deleted" because the column is NOT NULL;</li>
     *   <li>cart, cart_items and favorites are wiped (behavioural fingerprint, quasi-PII).</li>
     * </ul>
     *
     * <p>Repository lookups (login, /me, telegram) skip rows with {@code deleted_at IS NOT NULL},
     * so any previously issued JWT is rejected on next request.</p>
     */
    @Transactional
    public void deleteAccount(User user, DeleteAccountRequest request) {
        if (user == null) {
            throw new InvalidCredentialsException();
        }
        if (request == null || request.confirmation() == null
                || !constantTimeEquals(request.confirmation(), DELETE_CONFIRMATION_TOKEN)) {
            throw new BadRequestException("confirmation_mismatch");
        }

        String credential = request.credential();
        String method;
        if (user.getPasswordHash() != null) {
            if (credential == null || credential.isEmpty()
                    || !passwordEncoder.matches(credential, user.getPasswordHash())) {
                throw new InvalidCredentialsException();
            }
            method = "password";
        } else if (user.getTelegramId() != null) {
            // R8: для TG-only требуем одноразовый код из telegram_delete_challenges.
            // Старый fallback (credential = telegramId) убран: ID статичен и
            // утекает в URL некоторых клиентов, что слабый секрет.
            String provided = credential == null ? "" : credential.trim();
            if (!deleteChallengeService.consumeCode(user.getTelegramId(), provided)) {
                throw new InvalidCredentialsException();
            }
            method = "telegram_code";
        } else {
            // account has neither password nor telegramId — should never happen,
            // but we still let the operation proceed because there is nothing to verify.
            method = "none";
        }

        String oldEmail = user.getEmail();
        Long oldTelegramId = user.getTelegramId();
        String legacyEmailHash = oldEmail == null ? "n/a" : sha256Hex(oldEmail);

        user.setEmail("deleted-" + user.getId() + "@deleted.local");
        user.setName("deleted");
        user.setSurname(null);
        user.setPhone(null);
        user.setDateOfBirth(null);
        user.setPasswordHash(null);
        user.setTelegramId(null);
        user.setNewsletterPromos(false);
        user.setNewsletterCollections(false);
        user.setNewsletterProjects(false);
        user.setDeletedAt(Instant.now());

        userRepository.save(user);

        // Cart и favorites — поведенческие данные (GDPR Art.4(1) квази-PII).
        // Удаляем полностью; orders остаются для legal/accounting (V19 RESTRICT).
        int removedItems = cartItemRepository.deleteAllByUserId(user.getId());
        int removedFavorites = favoriteRepository.deleteAllByUserId(user.getId());
        int removedCarts = cartRepository.deleteByUserId(user.getId());
        // site_events и product_interest_events переживают удаление (это исторический
        // факт аналитики, не текущее состояние), но связь с личностью рвётся
        // явным UPDATE, а не ожиданием ON DELETE SET NULL, которое здесь не
        // сработает (мягкое удаление не удаляет саму строку users).
        int detachedSiteEvents = siteEventRepository.clearUserId(user.getId());
        int detachedProductInterest = productInterestEventRepository.clearUserId(user.getId());
        int removedStockAlerts = productStockAlertRepository != null
                ? productStockAlertRepository.deleteByUserId(user.getId()) : 0;
        int removedTelegramTokens = telegramAuthTokenRepository != null
                ? telegramAuthTokenRepository.deleteByUserId(user.getId()) : 0;
        if (oldTelegramId != null && telegramAuthTokenRepository != null) {
            removedTelegramTokens += telegramAuthTokenRepository.deleteByTelegramId(oldTelegramId);
        }
        int removedDeleteChallenges = (oldTelegramId != null && telegramDeleteChallengeRepository != null)
                ? telegramDeleteChallengeRepository.deleteByTelegramId(oldTelegramId) : 0;
        int removedBotVisits = (oldTelegramId != null && botVisitRepository != null)
                ? botVisitRepository.deleteByTelegramId(oldTelegramId) : 0;
        int removedVerificationCodes = (oldEmail != null && !oldEmail.isBlank())
                ? verificationCodeRepository.deleteByEmailIgnoreCase(oldEmail.trim().toLowerCase()) : 0;

        log.atInfo()
                .addKeyValue("event", "account_deleted")
                .addKeyValue("user_id", user.getId())
                .addKeyValue("method", method)
                .addKeyValue("legacy_email_hash", legacyEmailHash)
                .addKeyValue("cart_items_removed", removedItems)
                .addKeyValue("favorites_removed", removedFavorites)
                .addKeyValue("carts_removed", removedCarts)
                .addKeyValue("site_events_detached", detachedSiteEvents)
                .addKeyValue("product_interest_detached", detachedProductInterest)
                .addKeyValue("stock_alerts_removed", removedStockAlerts)
                .addKeyValue("telegram_tokens_removed", removedTelegramTokens)
                .addKeyValue("delete_challenges_removed", removedDeleteChallenges)
                .addKeyValue("bot_visits_removed", removedBotVisits)
                .addKeyValue("verification_codes_removed", removedVerificationCodes)
                .log("account deletion completed");
    }

    /**
     * GDPR Art.20 — right to data portability.
     *
     * <p>Aggregates all user-owned data into a single machine-readable response:
     * profile fields, orders + items, cart + items, favorites, behavioural
     * product-interest events, and a count of verification codes ever issued.
     * Projects entities into DTOs inside this transaction (open-in-view: false)
     * so lazy relations stay safe.</p>
     */
    @Transactional(readOnly = true)
    public AccountExportResponse exportAccountData(User user) {
        if (user == null) {
            throw new InvalidCredentialsException();
        }

        UserExportDto userDto = new UserExportDto(
                user.getId(),
                user.getEmail(),
                user.getName(),
                user.getSurname(),
                user.getPhone(),
                user.getDateOfBirth(),
                user.getTelegramId(),
                user.isNewsletter(),
                user.isNewsletterPromos(),
                user.isNewsletterCollections(),
                user.isNewsletterProjects(),
                user.isPrivacyAccepted(),
                user.getRole(),
                user.getCreatedAt(),
                user.getUpdatedAt(),
                user.getPasswordHash() != null,
                user.getTelegramId() != null
        );

        List<OrderExportDto> orders = orderRepository.findByUserIdOrderByCreatedAtDesc(user.getId()).stream()
                .map(order -> {
                    List<OrderItemExportDto> items = order.getItems().stream()
                            .map(it -> new OrderItemExportDto(
                                    it.getProduct().getId(),
                                    it.getProduct().getTitle(),
                                    it.getSize(),
                                    it.getQuantity(),
                                    it.getPrice()))
                            .toList();
                    return new OrderExportDto(
                            order.getId(),
                            order.getStatus(),
                            order.getTotal(),
                            items,
                            order.getCreatedAt(),
                            order.getUpdatedAt());
                })
                .toList();

        Cart cart = cartRepository.findByUserId(user.getId()).orElse(null);
        CartExportDto cartDto;
        if (cart == null) {
            cartDto = new CartExportDto(Collections.emptyList(), null, null);
        } else {
            // Цена — та, что покупатель видит в корзине и на витрине, а не сырое
            // products.price: увидев в выгрузке другую, он решил бы, что его
            // обсчитали. У заказов выше — историческая, списанная цена.
            Map<String, BigDecimal> shown = shopperPrices.shown(
                    cart.getItems().stream().map(ci -> ci.getProduct()).toList());
            List<CartItemExportDto> cartItems = cart.getItems().stream()
                    .map(ci -> new CartItemExportDto(
                            ci.getProduct().getId(),
                            ci.getProduct().getTitle(),
                            shown.get(ci.getProduct().getId()),
                            ci.getSize(),
                            ci.getQuantity(),
                            ci.getCreatedAt()))
                    .toList();
            cartDto = new CartExportDto(cartItems, cart.getCreatedAt(), cart.getUpdatedAt());
        }

        List<Favorite> favoriteRows = favoriteRepository.findByUserId(user.getId());
        Map<String, BigDecimal> favoritePrices = shopperPrices.shown(
                favoriteRows.stream().map(Favorite::getProduct).toList());
        List<FavoriteExportDto> favorites = favoriteRows.stream()
                .map(fav -> new FavoriteExportDto(
                        fav.getProduct().getId(),
                        fav.getProduct().getTitle(),
                        favoritePrices.get(fav.getProduct().getId()),
                        fav.getCreatedAt()))
                .toList();

        // FK is ON DELETE SET NULL, so anonymised post-deletion rows drop out here.
        List<ProductInterestEventExportDto> productInterestEvents =
                productInterestEventRepository.findByUserIdOrderByCreatedAtDesc(user.getId()).stream()
                        .map(e -> new ProductInterestEventExportDto(
                                e.getProduct().getId(),
                                e.getProduct().getTitle(),
                                e.getEventType(),
                                e.getCreatedAt()))
                        .toList();

        List<SiteEventExportDto> siteEvents =
                siteEventRepository.findByUserIdOrderByOccurredAtDesc(user.getId()).stream()
                        .map(e -> new SiteEventExportDto(
                                e.getEventType(),
                                e.getOccurredAt(),
                                e.getProductId(),
                                e.getPath(),
                                e.getMarketplace()))
                        .toList();

        long verificationCodesIssued = user.getEmail() == null
                ? 0L
                : verificationCodeRepository.countByEmail(user.getEmail().trim().toLowerCase());

        log.atInfo()
                .addKeyValue("event", "account_exported")
                .addKeyValue("user_id", user.getId())
                .addKeyValue("orders_count", orders.size())
                .addKeyValue("favorites_count", favorites.size())
                .addKeyValue("cart_items_count", cartDto.items().size())
                .addKeyValue("product_interest_events_count", productInterestEvents.size())
                .addKeyValue("site_events_count", siteEvents.size())
                .log("account data exported");

        return new AccountExportResponse(
                userDto, orders, cartDto, favorites, productInterestEvents, siteEvents,
                verificationCodesIssued, Instant.now());
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) return false;
        byte[] aBytes = a.getBytes(StandardCharsets.UTF_8);
        byte[] bBytes = b.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(aBytes, bBytes);
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            return "sha256_unavailable";
        }
    }
}
