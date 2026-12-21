-- V43: Wave 4B checkout hardening (PostgreSQL 14+ compatible)
ALTER TABLE orders
    ALTER COLUMN user_id DROP NOT NULL,
    ADD COLUMN stock_released BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN idempotency_request_hash VARCHAR(64);

UPDATE orders
SET stock_released = true
WHERE status IN ('pending', 'cancelled', 'payment_failed', 'refunded', 'returned', 'expired_pickup')
  AND stock_released = false;

ALTER TABLE payments
    ADD COLUMN confirmation_url VARCHAR(2048);

CREATE INDEX idx_orders_unpaid_sweep
    ON orders (status, created_at)
    WHERE status IN ('draft', 'pending', 'awaiting_payment') AND stock_released = false;
