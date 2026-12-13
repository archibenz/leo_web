package com.reinasleo.api.service;

import com.reinasleo.api.dto.*;
import com.reinasleo.api.exception.TokenAlreadyConsumedException;
import com.reinasleo.api.model.TelegramAuthToken;
import com.reinasleo.api.model.User;
import com.reinasleo.api.repository.TelegramAuthTokenRepository;
import com.reinasleo.api.repository.UserRepository;
import com.reinasleo.api.security.JwtService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.UUID;

@Service
public class BotAuthService {

    private final TelegramAuthTokenRepository tokenRepository;
    private final UserRepository userRepository;
    private final JwtService jwtService;
    private final TelegramIdentityService identities;

    @Value("${app.bot.username}")
    private String botUsername;

    public BotAuthService(TelegramAuthTokenRepository tokenRepository,
                          UserRepository userRepository,
                          JwtService jwtService, TelegramIdentityService identities) {
        this.tokenRepository = tokenRepository;
        this.userRepository = userRepository;
        this.jwtService = jwtService;
        this.identities = identities;
    }

    @Transactional
    public TelegramInitResponse initAuth() {
        String authToken = UUID.randomUUID().toString().replace("-", "");
        // Temporary placeholder — telegramId not known yet; use 0 as sentinel
        TelegramAuthToken entry = new TelegramAuthToken(
                authToken,
                0L,
                Instant.now().plusSeconds(600)
        );
        tokenRepository.save(entry);
        String deepLink = "https://t.me/" + botUsername + "?start=auth_" + authToken;
        return new TelegramInitResponse(authToken, deepLink);
    }

    @Transactional
    public BotAuthResponse botLogin(Long telegramId, String authToken) {
        rejectSsoToken(authToken);
        TelegramAuthToken entry = tokenRepository.findByTokenAndUsedFalse(authToken)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "auth_token_not_found"));

        if (entry.getExpiresAt().isBefore(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.GONE, "auth_token_expired");
        }

        User user = userRepository.findByTelegramId(telegramId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "user_not_found"));

        String loginToken = UUID.randomUUID().toString().replace("-", "");
        TelegramAuthToken loginEntry = new TelegramAuthToken(
                loginToken,
                telegramId,
                Instant.now().plusSeconds(600)
        );
        loginEntry.setUser(user);
        tokenRepository.save(loginEntry);

        entry.setUser(user);
        entry.markUsed();
        tokenRepository.save(entry);

        userRepository.flush();
        identities.refreshFromTrustedBotLogin(user.getId(), telegramId);
        return new BotAuthResponse(loginToken);
    }

    @Transactional
    public BotAuthResponse botRegister(Long telegramId, String phone, String firstName, String surname, String authToken) {
        rejectSsoToken(authToken);
        TelegramAuthToken entry = tokenRepository.findByTokenAndUsedFalse(authToken)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "auth_token_not_found"));

        if (entry.getExpiresAt().isBefore(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.GONE, "auth_token_expired");
        }

        // Idempotent: if user already registered via TG
        User user = userRepository.findByTelegramId(telegramId).orElseGet(() -> {
            String name = firstName != null ? firstName.trim() : "User";
            User newUser = new User(telegramId, phone, name);
            if (surname != null && !surname.isBlank()) {
                newUser.setSurname(surname.trim());
            }
            return userRepository.save(newUser);
        });

        String loginToken = UUID.randomUUID().toString().replace("-", "");
        TelegramAuthToken loginEntry = new TelegramAuthToken(
                loginToken,
                telegramId,
                Instant.now().plusSeconds(600)
        );
        loginEntry.setUser(user);
        tokenRepository.save(loginEntry);

        entry.setUser(user);
        entry.markUsed();
        tokenRepository.save(entry);

        userRepository.flush();
        identities.refreshFromTrustedBotLogin(user.getId(), telegramId);
        return new BotAuthResponse(loginToken);
    }

    @Transactional
    public PollAuthResponse pollAuth(String initToken) {
        rejectSsoToken(initToken);
        // Pre-check: token must exist and not be expired. We need to
        // distinguish "still pending" (used=false) from "ready" (used=true) —
        // the atomic delete below only fires for the ready case, so a read
        // is required to decide which branch we are on. The actual claim
        // (delete + user_id fetch) is then atomic via deleteAndReturnUserId.
        TelegramAuthToken entry = tokenRepository.findById(initToken)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "token_not_found"));

        if (entry.getExpiresAt().isBefore(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.GONE, "token_expired");
        }

        if (!entry.isUsed() || entry.getUserId() == null) {
            return PollAuthResponse.pending();
        }

        // Atomic delete + return: closes the TOCTOU window between the
        // is-ready read above and the actual claim. Empty means another
        // poll won the race.
        UUID userId = tokenRepository.deleteAndReturnUserId(initToken)
                .orElseThrow(TokenAlreadyConsumedException::new);

        User user = userRepository.findActiveById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "user_not_found"));

        String jwt = jwtService.generateToken(user.getId(), user.getEmail());
        return PollAuthResponse.ready(jwt);
    }

    @Transactional(readOnly = true)
    public BotCheckUserResponse checkUser(Long telegramId) {
        return userRepository.findByTelegramId(telegramId)
                .map(user -> new BotCheckUserResponse(true, user.getFullName()))
                .orElse(new BotCheckUserResponse(false, null));
    }

    @Transactional
    public void botOrganicRegister(Long telegramId, String phone, String firstName, String surname) {
        if (userRepository.findByTelegramId(telegramId).isPresent()) {
            return;
        }

        String name = firstName != null ? firstName.trim() : "User";
        User newUser = new User(telegramId, phone, name);
        if (surname != null && !surname.isBlank()) {
            newUser.setSurname(surname.trim());
        }
        userRepository.save(newUser);
    }

    @Transactional
    public LoginResponse exchangeToken(String loginToken) {
        rejectSsoToken(loginToken);
        // Single round-trip atomic claim: marks token used AND returns user_id,
        // eliminating the TOCTOU window between UPDATE and re-fetch. Empty if
        // token is consumed, expired, or never bound to a user.
        UUID userId = tokenRepository.claimAndReturnUserId(loginToken)
                .orElseThrow(TokenAlreadyConsumedException::new);

        User user = userRepository.findActiveById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "user_not_found"));

        String jwt = jwtService.generateToken(user.getId(), user.getEmail());
        return new LoginResponse(jwt, user.getId(), user.getEmail(), user.getName(), user.getSurname(), user.getRole());
    }

    private static void rejectSsoToken(String token) {
        if (token != null && (token.startsWith("sc1_") || token.startsWith("sh1_") || token.startsWith("sr1_"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "auth_token_invalid");
        }
    }
}
