ALTER TABLE oauth_clients ADD COLUMN require_passkey INTEGER NOT NULL DEFAULT 0 CHECK (require_passkey IN (0, 1));
