package com.reinasleo.api.config;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.reinasleo.api.security.ClientIpResolver;
import com.reinasleo.api.security.RequestPaths;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.Semaphore;

@Component
@Order(1)
public class RateLimitFilter implements Filter {

    private static final int MAX_BUCKETS = 10_000;
    private static final int OTP_MAX_CONCURRENT_PER_IP = 2;
    private static final Duration EVICTION_AFTER_ACCESS = Duration.ofMinutes(5);

    private final Cache<String, Bucket> authBuckets = buildCache();
    private final Cache<String, Bucket> ssoBuckets = buildCache();
    private final Cache<String, Bucket> telegramBuckets = buildCache();
    private final Cache<String, Bucket> telegramLinkStatusBuckets = buildCache();
    private final Cache<String, Bucket> deleteChallengeBuckets = buildCache();
    private final Cache<String, Bucket> botBuckets = buildCache();
    private final Cache<String, Bucket> contactBuckets = buildCache();
    private final Cache<String, Bucket> checkoutBuckets = buildCache();
    private final Cache<String, Bucket> eventsBuckets = buildCache();
    private final Cache<String, Bucket> integrationsBuckets = buildCache();
    private final Cache<String, Semaphore> otpConcurrencySemaphores = buildCache();

    private final Counter authHitCounter;
    private final Counter otpConcurrencyHitCounter;
    private final Counter telegramHitCounter;
    private final Counter telegramLinkStatusHitCounter;
    private final Counter deleteChallengeHitCounter;
    private final Counter botHitCounter;
    private final Counter contactHitCounter;
    private final Counter checkoutHitCounter;
    private final Counter eventsHitCounter;
    private final Counter integrationsHitCounter;

    // Единственный предел в этом фильтре, вынесенный в настройку. Причина не в
    // том, что он особенный, а в том, что набор тестов бьёт в ручку 14 раз, и
    // боевое значение 10/мин честно его срезает. Ослабить боевое ради тестов
    // значило бы поменять защиту под удобство проверки; вместо этого тестовый
    // профиль поднимает планку, а отдельный тест с низкой планкой доказывает,
    // что сторож срабатывает. Заодно число становится правимым на проде без
    // пересборки — на случай, если отправитель однажды начнёт ходить чаще.
    private final int integrationsPerMinute;

    public RateLimitFilter(MeterRegistry meters,
                           @Value("${app.rate-limit.integrations-per-minute:10}") int integrationsPerMinute) {
        this.integrationsPerMinute = integrationsPerMinute;
        this.authHitCounter = hitCounter(meters, "auth");
        this.otpConcurrencyHitCounter = hitCounter(meters, "otp_concurrency");
        this.telegramHitCounter = hitCounter(meters, "telegram");
        this.telegramLinkStatusHitCounter = hitCounter(meters, "telegram_link_status");
        this.deleteChallengeHitCounter = hitCounter(meters, "delete_challenge");
        this.botHitCounter = hitCounter(meters, "bot");
        this.contactHitCounter = hitCounter(meters, "contact");
        this.checkoutHitCounter = hitCounter(meters, "checkout");
        this.eventsHitCounter = hitCounter(meters, "events");
        this.integrationsHitCounter = hitCounter(meters, "integrations");
    }

    private static Counter hitCounter(MeterRegistry meters, String bucket) {
        return Counter.builder("reinasleo.rate_limit.hit")
                .tag("bucket", bucket)
                .register(meters);
    }

    private static <V> Cache<String, V> buildCache() {
        return Caffeine.newBuilder()
                .expireAfterAccess(EVICTION_AFTER_ACCESS)
                .maximumSize(MAX_BUCKETS)
                .build();
    }

    @Override
    public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        HttpServletRequest req = (HttpServletRequest) request;
        HttpServletResponse res = (HttpServletResponse) response;
        String path = RequestPaths.normalizedPath(req);
        // This endpoint is limited after JWT validation in the security chain.
        if (path.equals("/api/auth/analytics-session") && "GET".equals(req.getMethod())) {
            chain.doFilter(request, response);
            return;
        }
        String ip = ClientIpResolver.resolve(req);

        // Telegram polling (/api/auth/telegram/poll) needs frequent calls — frontend
        // polls every ~1s during the OAuth deep-link window. Separate it from the
        // password-auth bucket so legitimate poll traffic does not exhaust the
        // /api/auth/** allowance and so token-init farming sits in a smaller bucket.
        // Delete-challenge has a per-user (Telegram message) cost — narrower limit
        // discourages abuse-by-replay.
        if (path.equals("/api/auth/me/delete-challenge")) {
            if (isRateLimited(deleteChallengeBuckets, ip, res,
                    this::createDeleteChallengeBucket, deleteChallengeHitCounter)) return;
        } else if (path.equals("/api/auth/me/telegram-link/status") && "GET".equals(req.getMethod())) {
            if (isRateLimited(telegramLinkStatusBuckets, ip, res,
                    this::createTelegramLinkStatusBucket, telegramLinkStatusHitCounter)) return;
        } else if (path.startsWith("/api/auth/sso/")) {
            if (isRateLimited(ssoBuckets, ip, res, this::createTelegramBucket, authHitCounter)) return;
        } else if (path.startsWith("/api/auth/telegram/")) {
            if (isRateLimited(telegramBuckets, ip, res, this::createTelegramBucket, telegramHitCounter)) return;
        } else if (path.startsWith("/api/auth/")) {
            if (isRateLimited(authBuckets, ip, res, this::createAuthBucket, authHitCounter)) return;
        } else if (path.startsWith("/api/bot/")) {
            if (isRateLimited(botBuckets, ip, res, this::createBotBucket, botHitCounter)) return;
        } else if (path.equals("/api/contact") && "POST".equalsIgnoreCase(req.getMethod())) {
            if (isRateLimited(contactBuckets, ip, res, this::createContactBucket, contactHitCounter)) return;
        } else if (path.equals("/api/checkout") && "POST".equalsIgnoreCase(req.getMethod())) {
            // Webhook /api/payments/yookassa/webhook намеренно НЕ лимитируется:
            // лимит по IP мог бы дропнуть легитимные ретраи YooKassa.
            if (isRateLimited(checkoutBuckets, ip, res, this::createCheckoutBucket, checkoutHitCounter)) return;
        } else if (path.equals("/api/events") && "POST".equalsIgnoreCase(req.getMethod())) {
            if (isRateLimited(eventsBuckets, ip, res, this::createEventsBucket, eventsHitCounter)) return;
        } else if (path.startsWith("/api/integrations/")) {
            if (isRateLimited(integrationsBuckets, ip, res, this::createIntegrationsBucket, integrationsHitCounter)) return;
        }

        if (isOtpVerifyingEndpoint(req.getMethod(), path)) {
            Semaphore semaphore = otpConcurrencySemaphores.get(ip, k -> new Semaphore(OTP_MAX_CONCURRENT_PER_IP));
            if (!semaphore.tryAcquire()) {
                otpConcurrencyHitCounter.increment();
                writeTooManyRequests(res, 1L);
                return;
            }
            try {
                chain.doFilter(request, response);
            } finally {
                semaphore.release();
            }
            return;
        }

        chain.doFilter(request, response);
    }

    private static boolean isOtpVerifyingEndpoint(String method, String path) {
        if ("POST".equalsIgnoreCase(method)) {
            return "/api/auth/register".equals(path) || "/api/auth/link-email".equals(path);
        }
        return "DELETE".equalsIgnoreCase(method) && "/api/auth/me".equals(path);
    }

    private boolean isRateLimited(Cache<String, Bucket> buckets, String ip, HttpServletResponse res,
                                   java.util.function.Supplier<Bucket> factory,
                                   Counter hitCounter) throws IOException {
        Bucket bucket = buckets.get(ip, k -> factory.get());
        ConsumptionProbe probe = bucket.tryConsumeAndReturnRemaining(1);
        if (probe.isConsumed()) {
            return false;
        }
        hitCounter.increment();
        // RFC 6585 §4: Retry-After tells the client when to back off until.
        // bucket4j returns nanos until enough tokens refill for one consume.
        long retryAfterSeconds = Math.max(1, probe.getNanosToWaitForRefill() / 1_000_000_000L);
        writeTooManyRequests(res, retryAfterSeconds);
        return true;
    }

    private static void writeTooManyRequests(HttpServletResponse res, long retryAfterSeconds) throws IOException {
        res.setStatus(429);
        res.setHeader("Retry-After", String.valueOf(retryAfterSeconds));
        res.setContentType("application/json");
        res.getWriter().write("{\"message\":\"Too many requests. Try again later.\"}");
    }

    private Bucket createAuthBucket() {
        return Bucket.builder()
                .addLimit(Bandwidth.simple(10, Duration.ofMinutes(1)))
                .build();
    }

    private Bucket createTelegramLinkStatusBucket() {
        return Bucket.builder()
                .addLimit(Bandwidth.simple(30, Duration.ofMinutes(1)))
                .build();
    }

    private Bucket createTelegramBucket() {
        // 60 req/min: covers ~1s poll during the OAuth window plus init/exchange,
        // while still capping token-farming at 3600/hour per IP.
        return Bucket.builder()
                .addLimit(Bandwidth.simple(60, Duration.ofMinutes(1)))
                .build();
    }

    private Bucket createDeleteChallengeBucket() {
        // Each call sends a Telegram message — 3 per 15 min is enough for a
        // legitimate user retrying, and tight enough to make spam pointless.
        return Bucket.builder()
                .addLimit(Bandwidth.simple(3, Duration.ofMinutes(15)))
                .build();
    }

    private Bucket createBotBucket() {
        return Bucket.builder()
                .addLimit(Bandwidth.simple(30, Duration.ofMinutes(1)))
                .build();
    }

    private Bucket createIntegrationsBucket() {
        // Приём цен от аналитики ходит РАЗ В СУТКИ одним запросом, поэтому
        // предел здесь не про легитимную нагрузку — в неё уложится и десяток
        // повторов при сбое. Он про другое: путь стоит под permitAll (реальная
        // проверка — секрет в контроллере), nginx уводит на Spring ВСЕ /api/*,
        // значит ручка достижима снаружи, а тело разбирается раньше, чем
        // сверяется секрет: @RequestBody резолвится до входа в метод. Без
        // предела кто угодно, нашедший путь, заставляет нас разбирать пачки до
        // 500 строк сколько угодно раз. Секрет при этом не утекает и записи не
        // происходит — это сторож от расхода, а не от доступа.
        //
        // Заведён ДО первой выкатки намеренно: ставить предел на работающую
        // ручку страшнее — каждая правка числа обсуждалась бы с оглядкой «не
        // оборвём ли живую отправку».
        return Bucket.builder()
                .addLimit(Bandwidth.simple(integrationsPerMinute, Duration.ofMinutes(1)))
                .build();
    }

    private Bucket createContactBucket() {
        return Bucket.builder()
                .addLimit(Bandwidth.simple(3, Duration.ofMinutes(1)))
                .build();
    }

    private Bucket createCheckoutBucket() {
        // Каждый вызов создаёт платёж у YooKassa и декрементит сток — 5/мин
        // на IP хватает легитимному покупателю (ретраи карт), фарм дорог.
        return Bucket.builder()
                .addLimit(Bandwidth.simple(5, Duration.ofMinutes(1)))
                .build();
    }

    private Bucket createEventsBucket() {
        // Пачка до 20 событий за вызов, флаш на visibilitychange/pagehide —
        // за сессию покупки это единицы вызовов, но за общим IP (офис, NAT)
        // сидит много вкладок сразу. 60/мин с запасом покрывает нормальный
        // просмотр и всё равно ограничивает шторм: событие дешевле запроса
        // (см. риски в плане), лимит держит именно частоту запросов.
        return Bucket.builder()
                .addLimit(Bandwidth.simple(60, Duration.ofMinutes(1)))
                .build();
    }
}
