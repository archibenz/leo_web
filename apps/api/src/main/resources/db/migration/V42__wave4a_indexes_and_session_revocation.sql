-- Wave 4A: site_events indexes & server-side JWT revocation on logout/account deletion

CREATE INDEX IF NOT EXISTS idx_se_user_id
    ON site_events (user_id)
    WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_se_session_occurred
    ON site_events (session_key, occurred_at)
    WHERE session_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS revoked_jwt_tokens (
    token_hash VARCHAR(64) PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_revoked_jwt_expires
    ON revoked_jwt_tokens (expires_at);
