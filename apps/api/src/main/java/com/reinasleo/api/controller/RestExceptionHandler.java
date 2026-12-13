package com.reinasleo.api.controller;

import com.reinasleo.api.client.YooKassaApiException;
import com.reinasleo.api.exception.BadRequestException;
import com.reinasleo.api.exception.BelowCostException;
import com.reinasleo.api.exception.CheckoutDisabledException;
import com.reinasleo.api.exception.ConflictException;
import com.reinasleo.api.exception.EmailAlreadyExistsException;
import com.reinasleo.api.exception.EmailDeliveryException;
import com.reinasleo.api.exception.IllegalStateTransitionException;
import com.reinasleo.api.exception.InvalidCredentialsException;
import com.reinasleo.api.exception.InvalidVerificationCodeException;
import com.reinasleo.api.exception.NotFoundException;
import com.reinasleo.api.exception.OutOfStockException;
import com.reinasleo.api.exception.TokenAlreadyConsumedException;
import com.reinasleo.api.exception.UnauthorizedException;
import com.reinasleo.api.errors.AppErrorCollector;
import com.reinasleo.api.util.UploadMessages;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import org.postgresql.util.PSQLException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.HashMap;
import java.sql.SQLException;
import java.util.Locale;
import java.util.Map;

@RestControllerAdvice
public class RestExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(RestExceptionHandler.class);

    // Ошибки 5xx уходят ещё и в аналитику (app_error): тревоги владельцу шлёт
    // её бот, до Telegram сервер сайта из RU не достаёт.
    private final AppErrorCollector errors;

    public RestExceptionHandler(AppErrorCollector errors) {
        this.errors = errors;
    }

    // Шаблон маршрута (/api/admin/products/{id}), а не сырой адрес: в сыром
    // бывают id и query, а группа ошибки не должна дробиться по ним.
    private static String route(HttpServletRequest request) {
        Object pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        return pattern != null ? pattern.toString() : null;
    }

    private void report(String kind, Throwable ex, HttpServletRequest request, int status) {
        errors.recordThrowable(kind, ex, request.getMethod(), route(request), status);
    }

    @ExceptionHandler({MethodArgumentNotValidException.class, BindException.class})
    public ResponseEntity<Map<String, Object>> handleValidation(Exception ex) {
        var bindingResult = ex instanceof MethodArgumentNotValidException manve
                ? manve.getBindingResult()
                : ((BindException) ex).getBindingResult();

        Map<String, Object> body = new HashMap<>();
        body.put("message", "Validation failed");
        body.put("errors", bindingResult.getFieldErrors().stream()
                .map(error -> Map.of("field", error.getField(), "message", error.getDefaultMessage()))
                .toList());
        return ResponseEntity.badRequest().body(body);
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<Map<String, Object>> handleConstraint(ConstraintViolationException ex) {
        Map<String, Object> body = Map.of(
                "message", "Validation failed",
                "errors", ex.getConstraintViolations().stream()
                        .map(v -> Map.of("field", v.getPropertyPath().toString(), "message", v.getMessage()))
                        .toList()
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    @ExceptionHandler(InvalidCredentialsException.class)
    public ResponseEntity<Map<String, Object>> handleInvalidCredentials(InvalidCredentialsException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getMessage(),
                "error", "invalid_credentials"
        );
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(body);
    }

    @ExceptionHandler(InvalidVerificationCodeException.class)
    public ResponseEntity<Map<String, Object>> handleInvalidCode(InvalidVerificationCodeException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getMessage(),
                "error", "invalid_code"
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    @ExceptionHandler(TokenAlreadyConsumedException.class)
    public ResponseEntity<Map<String, Object>> handleTokenConsumed(TokenAlreadyConsumedException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getMessage(),
                "error", "token_already_consumed"
        );
        return ResponseEntity.status(HttpStatus.GONE).body(body);
    }

    @ExceptionHandler(EmailAlreadyExistsException.class)
    public ResponseEntity<Map<String, Object>> handleEmailExists(EmailAlreadyExistsException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getMessage(),
                "error", "email_exists"
        );
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(EmailDeliveryException.class)
    public ResponseEntity<Map<String, Object>> handleEmailDelivery(EmailDeliveryException ex, HttpServletRequest request) {
        log.error("Email delivery failed: {}", ex.getMessage());
        report("http_5xx", ex, request, 503);
        Map<String, Object> body = Map.of(
                "message", "Unable to send verification email, please try again shortly",
                "error", "email_delivery_failed"
        );
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
    }

    @ExceptionHandler(OutOfStockException.class)
    public ResponseEntity<Map<String, Object>> handleOutOfStock(OutOfStockException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getMessage(),
                "error", "out_of_stock",
                "productId", ex.getProductId(),
                "requested", ex.getRequestedQuantity(),
                "available", ex.getAvailableStock()
        );
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> handleResponseStatus(ResponseStatusException ex, HttpServletRequest request) {
        if (ex.getStatusCode().is5xxServerError()) {
            report("http_5xx", ex, request, ex.getStatusCode().value());
        }
        Map<String, Object> body = Map.of("message", ex.getReason() != null ? ex.getReason() : "Error");
        return ResponseEntity.status(ex.getStatusCode()).body(body);
    }

    @ExceptionHandler(MissingRequestHeaderException.class)
    public ResponseEntity<Map<String, Object>> handleMissingHeader(MissingRequestHeaderException ex) {
        Map<String, Object> body = Map.of(
                "message", "Missing required header: " + ex.getHeaderName(),
                "error", "missing_header"
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, Object>> handleUnreadableBody(HttpMessageNotReadableException ex) {
        Map<String, Object> body = Map.of(
                "message", "Malformed request body",
                "error", "malformed_body"
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> handleIllegalArgument(IllegalArgumentException ex) {
        log.debug("Generic IllegalArgumentException at boundary: {}", ex.getMessage());
        Map<String, Object> body = Map.of(
                "message", "Bad request",
                "error", "bad_request"
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    /**
     * Отказ продать ниже себестоимости.
     *
     * Форма ответа НАРОЧНО та же, что у проверки полей выше: {message, errors:
     * [{field, message}]}. У витрины для неё уже есть разбор
     * (components/editor/tickerFieldErrors.ts), то есть новый вид отказа ей
     * показывать нечем не придётся — она умеет.
     *
     * 400, а не 409: это неверный ввод, который владелец поправит прямо в
     * форме, а не столкновение с чужой правкой.
     */
    @ExceptionHandler(BelowCostException.class)
    public ResponseEntity<Map<String, Object>> handleBelowCost(BelowCostException ex) {
        Map<String, Object> body = Map.of(
                "message", "Validation failed",
                "errors", ex.getViolations().stream()
                        .map(v -> Map.of("field", v.field(), "message", v.message()))
                        .toList()
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    @ExceptionHandler(BadRequestException.class)
    public ResponseEntity<Map<String, Object>> handleBadRequest(BadRequestException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getCode(),
                "error", ex.getCode()
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    @ExceptionHandler(ConflictException.class)
    public ResponseEntity<Map<String, Object>> handleConflict(ConflictException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getCode(),
                "error", ex.getCode()
        );
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(NotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleNotFound(NotFoundException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getCode(),
                "error", ex.getCode()
        );
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(body);
    }

    @ExceptionHandler(UnauthorizedException.class)
    public ResponseEntity<Map<String, Object>> handleUnauthorized(UnauthorizedException ex) {
        Map<String, Object> body = Map.of(
                "message", ex.getCode(),
                "error", ex.getCode()
        );
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(body);
    }

    @ExceptionHandler(CheckoutDisabledException.class)
    public ResponseEntity<Map<String, Object>> handleCheckoutDisabled(CheckoutDisabledException ex) {
        Map<String, Object> body = Map.of(
                "message", "Checkout is temporarily unavailable",
                "error", "checkout_disabled"
        );
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
    }

    @ExceptionHandler(YooKassaApiException.class)
    public ResponseEntity<Map<String, Object>> handleYooKassaApi(YooKassaApiException ex, HttpServletRequest request) {
        report("http_5xx", ex, request, 502);
        // Детали (статус провайдера) уходят в лог; клиенту — только generic
        // сообщение. 502: наш запрос корректен, upstream провайдер недоступен.
        log.error("YooKassa API error (status {}): {}", ex.getStatus(), ex.getMessage());
        Map<String, Object> body = Map.of(
                "message", "Payment provider is unavailable, please try again later",
                "error", "payment_provider_error"
        );
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(body);
    }

    @ExceptionHandler(IllegalStateTransitionException.class)
    public ResponseEntity<Map<String, Object>> handleIllegalStateTransition(IllegalStateTransitionException ex) {
        Map<String, Object> body = Map.of(
                "message", "Illegal Order state transition",
                "error", "illegal_state_transition",
                "from", ex.getFromState(),
                "to", ex.getToState()
        );
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, Object>> handleDataIntegrity(org.springframework.dao.DataIntegrityViolationException ex) {
        Throwable cause = ex.getMostSpecificCause();
        // В лог — целиком, наружу — никогда: у PSQLException сообщение это
        // ServerErrorMessage.toString() вместе с «Detail: Failing row contains
        // (…)», то есть ЗНАЧЕНИЯМИ ВСЕХ КОЛОНОК отказавшей строки. Обработчик
        // глобальный, CHECK'и есть на order_items, payments, payment_events и
        // delivery_shipments, а чекаут и вебхук YooKassa открыты — отдать этот
        // текст значит отдать чужие данные заказа.
        log.warn("Data integrity violation: {}", cause.getMessage());

        // Ветка выбирается по SQLSTATE, а не по подстроке в сообщении: коды
        // стандартны и не зависят ни от драйвера, ни от локали сервера.
        // 23514 — check_violation у PostgreSQL, 23513 — он же у H2.
        String sqlState = cause instanceof SQLException sql ? sql.getSQLState() : null;
        String constraint = resolveConstraintName(cause);
        if ("23514".equals(sqlState) || "23513".equals(sqlState)) {
            // Наружу — только ИМЯ правила. Оно наше, оно не содержит данных и по
            // нему видно, что именно нарушено.
            Map<String, Object> body = Map.of(
                    "error", "constraint_violation",
                    "constraint", constraint,
                    "message", "Значение не проходит проверку базы: " + constraint
            );
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
        }
        if ("23503".equals(sqlState) || "23502".equals(sqlState)) {
            Map<String, Object> body = Map.of(
                    "error", "constraint_violation",
                    "message", "data_integrity_violation"
            );
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
        }
        if ("23505".equals(sqlState) && isEmailUniqueConstraint(constraint)) {
            // Two registrations racing on one email both pass the service check;
            // the unique index rejects the loser — answer 409 like the check does.
            Map<String, Object> body = Map.of(
                    "error", "email_exists",
                    "message", "email_exists"
            );
            return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
        }
        Map<String, Object> body = Map.of(
                "error", "conflict",
                "message", "conflict"
        );
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    private static String resolveConstraintName(Throwable cause) {
        if (cause instanceof PSQLException psql && psql.getServerErrorMessage() != null) {
            String pgConstraint = psql.getServerErrorMessage().getConstraint();
            if (pgConstraint != null && !pgConstraint.isBlank()) {
                return pgConstraint;
            }
        }
        return constraintName(cause != null ? cause.getMessage() : null);
    }

    private static boolean isEmailUniqueConstraint(String constraint) {
        if (constraint == null) {
            return false;
        }
        String lower = constraint.toLowerCase(Locale.ROOT);
        return "idx_users_email_lower".equals(lower)
                || "users_email_key".equals(lower)
                || lower.contains("users_email");
    }


    // Имя правила и только оно: буквы, цифры и подчёркивания в кавычках. Всё
    // остальное из сообщения драйвера наружу не идёт.
    private static final java.util.regex.Pattern CONSTRAINT_NAME =
            java.util.regex.Pattern.compile("constraint\\s+\"?([A-Za-z0-9_]+)\"?");

    private static String constraintName(String driverMessage) {
        if (driverMessage != null) {
            var matcher = CONSTRAINT_NAME.matcher(driverMessage);
            if (matcher.find()) {
                return matcher.group(1);
            }
        }
        return "unknown";
    }

    // Резолвер multipart отказывает ДО входа в контроллер, поэтому наш текст
    // про 8 МБ сюда не доедет. Без этого обработчика владелец получил бы
    // умолчание Spring вместо человеческих слов.
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<Map<String, Object>> handleTooLarge(MaxUploadSizeExceededException ex) {
        Map<String, Object> body = Map.of(
                "message", UploadMessages.TOO_LARGE_FOR_THE_REQUEST,
                "error", "file_too_large"
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body);
    }

    // Нет такого адреса / не тот метод — 404 и 405, а не 500. Без этих двух
    // обработчиков их ловил общий Exception ниже: любой неизвестный путь под
    // /api отвечал 500 и писал в лог «Unhandled exception», хотя сбоя нет.
    // Замечено 25.09 на удалённом POST /api/me/orders/checkout (lw-8i33).
    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<Map<String, Object>> handleNoRoute(NoResourceFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", "not_found", "error", "not_found"));
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<Map<String, Object>> handleWrongMethod(HttpRequestMethodNotSupportedException ex) {
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED)
                .body(Map.of("message", "method_not_allowed", "error", "method_not_allowed"));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> handleGeneric(Exception ex, HttpServletRequest request) {
        log.error("Unhandled exception", ex);
        report("exception", ex, request, 500);
        Map<String, Object> body = Map.of("message", "Unexpected error");
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(body);
    }
}
