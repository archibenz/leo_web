package com.reinasleo.api.controller;

import com.reinasleo.api.dto.*;
import com.reinasleo.api.model.User;
import com.reinasleo.api.security.AuthCookies;
import com.reinasleo.api.security.JwtService;
import com.reinasleo.api.service.AuthService;
import com.reinasleo.api.service.RevokedJwtTokenService;
import com.reinasleo.api.service.VerificationService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;
    private final VerificationService verificationService;
    private final AuthCookies authCookies;
    private final com.reinasleo.api.service.CrossHostSsoService sso;
    private final com.reinasleo.api.security.SiteSessionClaims siteSessionClaims;
    private final RevokedJwtTokenService revokedJwtTokenService;
    private final JwtService jwtService;

    @Autowired
    public AuthController(AuthService authService, VerificationService verificationService,
                          AuthCookies authCookies, com.reinasleo.api.service.CrossHostSsoService sso,
                          com.reinasleo.api.security.SiteSessionClaims siteSessionClaims,
                          RevokedJwtTokenService revokedJwtTokenService,
                          JwtService jwtService) {
        this.authService = authService;
        this.verificationService = verificationService;
        this.authCookies = authCookies;
        this.sso = sso;
        this.siteSessionClaims = siteSessionClaims;
        this.revokedJwtTokenService = revokedJwtTokenService;
        this.jwtService = jwtService;
    }

    public AuthController(AuthService authService, VerificationService verificationService,
                          AuthCookies authCookies, com.reinasleo.api.service.CrossHostSsoService sso,
                          com.reinasleo.api.security.SiteSessionClaims siteSessionClaims) {
        this(authService, verificationService, authCookies, sso, siteSessionClaims, null, null);
    }

    @PostMapping("/send-code")
    public ResponseEntity<Map<String, String>> sendCode(@Valid @RequestBody SendCodeRequest request) {
        verificationService.sendCode(request.email());
        return ResponseEntity.ok(Map.of("message", "Verification code sent"));
    }

    @PostMapping("/register")
    public ResponseEntity<LoginResponse> register(@Valid @RequestBody RegisterRequest request,
                                                  HttpServletResponse httpResponse) {
        LoginResponse response = authService.register(request);
        authCookies.issue(httpResponse, response.token());
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/login")
    public ResponseEntity<LoginResponse> login(@Valid @RequestBody LoginRequest request,
                                               HttpServletResponse httpResponse) {
        LoginResponse response = authService.login(request);
        authCookies.issue(httpResponse, response.token());
        return ResponseEntity.ok(response);
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(jakarta.servlet.http.HttpServletRequest request, HttpServletResponse httpResponse, @AuthenticationPrincipal User user) {
        if (user != null && request.getAttribute("sso_native_selected") == Boolean.TRUE) {
            try {
                CrossHostSsoController.origin(request);
                String sessionCookie = CrossHostSsoController.readCookie(request, AuthCookies.SESSION_COOKIE);
                if (sessionCookie != null) {
                    var claims = siteSessionClaims.requireCookie(request, user.getId());
                    sso.revokeIssued(claims, sessionCookie);
                }
            } catch (RuntimeException ignored) {
                // Local token revocation and cookie clearing must still run on duplicate
                // session cookies, non-prod origins (e.g. localhost), or mismatched Bearer headers.
            }
        }
        revokeRequestTokens(request);
        clearSsoCookies(httpResponse);
        authCookies.clear(httpResponse);
        return ResponseEntity.noContent().build();
    }

    // SecurityConfig protects all /api/auth/me/** with .authenticated(), so by
    // the time these handlers run @AuthenticationPrincipal User is guaranteed
    // non-null. Earlier null-checks were unreachable dead code that obscured
    // the security invariant — removed.

    @GetMapping("/me")
    public ResponseEntity<UserResponse> me(@AuthenticationPrincipal User user) {
        return ResponseEntity.ok(toUserResponse(user));
    }

    @PostMapping("/link-email")
    public ResponseEntity<UserResponse> linkEmail(
            @AuthenticationPrincipal User user,
            @Valid @RequestBody LinkEmailRequest request) {
        User updated = authService.linkEmail(user, request);
        return ResponseEntity.ok(toUserResponse(updated));
    }

    @PutMapping("/newsletter-preferences")
    public ResponseEntity<UserResponse> updateNewsletterPreferences(
            @AuthenticationPrincipal User user,
            @Valid @RequestBody NewsletterPreferencesRequest request) {
        User updated = authService.updateNewsletterPreferences(user, request);
        return ResponseEntity.ok(toUserResponse(updated));
    }

    @DeleteMapping("/me")
    public ResponseEntity<Void> deleteMe(
            @AuthenticationPrincipal User user,
            @Valid @RequestBody DeleteAccountRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        authService.deleteAccount(user, request);
        revokeRequestTokens(httpRequest);
        clearSsoCookies(httpResponse);
        authCookies.clear(httpResponse);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/me/delete-challenge")
    public ResponseEntity<Void> issueDeleteChallenge(@AuthenticationPrincipal User user) {
        authService.issueDeleteChallenge(user);
        return ResponseEntity.accepted().build();
    }

    @GetMapping("/me/export")
    public ResponseEntity<AccountExportResponse> exportMe(@AuthenticationPrincipal User user) {
        AccountExportResponse export = authService.exportAccountData(user);
        return ResponseEntity.ok(export);
    }

    private void revokeRequestTokens(HttpServletRequest request) {
        if (request == null || revokedJwtTokenService == null || jwtService == null) {
            return;
        }
        Set<String> candidates = new LinkedHashSet<>();
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (Cookie cookie : cookies) {
                if (AuthCookies.SESSION_COOKIE.equals(cookie.getName())
                        && cookie.getValue() != null
                        && !cookie.getValue().isBlank()) {
                    candidates.add(cookie.getValue());
                }
            }
        }
        String bearer = AuthCookies.extractBearerToken(request.getHeader("Authorization"));
        if (bearer != null) {
            candidates.add(bearer);
        }
        for (String token : candidates) {
            jwtService.tryExtractExpiration(token)
                    .ifPresent(expiresAt -> revokedJwtTokenService.revoke(token, expiresAt));
        }
    }

    private void clearSsoCookies(HttpServletResponse httpResponse) {
        if (sso == null) {
            return;
        }
        CrossHostSsoController.cookie(httpResponse, CrossHostSsoController.FLOW, "", 0);
        CrossHostSsoController.cookie(httpResponse, CrossHostSsoController.BRIDGE, "", 0);
        String logoutGeneration = sso.newLogoutGeneration();
        if (logoutGeneration != null) {
            CrossHostSsoController.cookie(
                    httpResponse,
                    CrossHostSsoController.SUPPRESS,
                    logoutGeneration,
                    com.reinasleo.api.security.CrossHostSsoCrypto.MAX_SESSION);
        }
    }

    private UserResponse toUserResponse(User user) {
        return new UserResponse(
                user.getId(), user.getEmail(), user.getName(),
                user.getSurname(), user.getDateOfBirth(), user.getCreatedAt(), user.getRole(),
                user.isNewsletterPromos(), user.isNewsletterCollections(), user.isNewsletterProjects(),
                user.getPasswordHash() != null, user.getTelegramId() != null);
    }
}
