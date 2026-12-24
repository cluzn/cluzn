-- Shapes that return in many tables. A domain carries its rule along, so no table can forget it.
CREATE DOMAIN address AS text CHECK (VALUE ~ '^0x[0-9a-f]{40}$');
CREATE DOMAIN hash32 AS text CHECK (VALUE ~ '^0x[0-9a-f]{64}$');
-- Large enough for every uint256, and never rounded.
CREATE DOMAIN amount AS numeric(78, 0) CHECK (VALUE >= 0);
-- SHA-256 in hex. Secrets themselves are never stored.
CREATE DOMAIN digest AS text CHECK (VALUE ~ '^[0-9a-f]{64}$');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet address NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_nonces (
  nonce text PRIMARY KEY CHECK (nonce ~ '^[0-9a-zA-Z]{16,64}$'),
  wallet address NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > issued_at)
);
-- Old nonces are deleted by their age.
CREATE INDEX auth_nonces_expires_at ON auth_nonces (expires_at);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  -- UNIQUE also gives the index that finds the session of a request.
  token_hash digest NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent_hash digest,
  CHECK (expires_at > created_at)
);
-- "Sign out everywhere" ends all sessions of one user, and deleting a user looks for them too.
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
  prefix text NOT NULL CHECK (length(prefix) BETWEEN 4 AND 16),
  -- UNIQUE also gives the index that finds the key of a request.
  key_hash digest NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
-- The list of keys on the page of their owner.
CREATE INDEX api_keys_user_id ON api_keys (user_id);
