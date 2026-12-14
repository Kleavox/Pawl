ALTER TABLE oauth_clients ADD COLUMN pkce_exempt_until TEXT;
ALTER TABLE oauth_clients ADD COLUMN access TEXT NOT NULL DEFAULT 'everyone' CHECK (access IN ('everyone', 'owner', 'listed'));
ALTER TABLE oauth_clients ADD COLUMN allowed_emails TEXT NOT NULL DEFAULT '[]';
