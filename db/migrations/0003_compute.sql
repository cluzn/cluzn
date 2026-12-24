CREATE TABLE gpu_models (
  gpu_id bigint PRIMARY KEY CHECK (gpu_id >= 0),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 32),
  price_per_hour amount NOT NULL,
  enabled boolean NOT NULL,
  updated_at timestamptz NOT NULL,
  updated_block bigint NOT NULL CHECK (updated_block >= 0)
);

CREATE TABLE gpu_price_history (
  gpu_id bigint NOT NULL REFERENCES gpu_models,
  block_number bigint NOT NULL CHECK (block_number >= 0),
  log_index integer NOT NULL CHECK (log_index >= 0),
  price_per_hour amount NOT NULL,
  changed_at timestamptz NOT NULL,
  -- The key is also the order in which one price line is read.
  PRIMARY KEY (gpu_id, block_number, log_index)
);

CREATE TABLE compute_orders (
  order_id bigint PRIMARY KEY CHECK (order_id >= 0),
  buyer address NOT NULL,
  gpu_id bigint NOT NULL REFERENCES gpu_models,
  status text NOT NULL CHECK (status IN ('open', 'closed')),
  minutes_total bigint NOT NULL CHECK (minutes_total > 0),
  minutes_used bigint NOT NULL DEFAULT 0 CHECK (minutes_used >= 0),
  minutes_in_jobs bigint NOT NULL DEFAULT 0 CHECK (minutes_in_jobs >= 0),
  paid amount NOT NULL,
  released amount NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  updated_block bigint NOT NULL CHECK (updated_block >= 0),
  CHECK (minutes_used + minutes_in_jobs <= minutes_total)
);
-- "Your orders" lists the orders of one wallet, newest first.
CREATE INDEX compute_orders_buyer ON compute_orders (buyer, order_id DESC);

CREATE TABLE compute_specs (
  spec_hash hash32 PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  image text NOT NULL CHECK (length(image) BETWEEN 1 AND 255),
  -- The last guard after the browser and the API: a private key is never stored.
  ssh_public_key text NOT NULL
    CHECK (length(ssh_public_key) <= 4096 AND ssh_public_key !~* 'private key'),
  options jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(options) = 'object'),
  -- AES-256-GCM with FIELD_KEY. The database never sees the text.
  encrypted_fields bytea,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Deleting a user removes their specs.
CREATE INDEX compute_specs_user_id ON compute_specs (user_id);

CREATE TABLE compute_jobs (
  job_id bigint PRIMARY KEY CHECK (job_id >= 0),
  order_id bigint NOT NULL REFERENCES compute_orders,
  -- No foreign key: a job can be requested on the chain with a hash that was never saved here.
  spec_hash hash32 NOT NULL,
  status text NOT NULL CHECK (status IN ('requested', 'running', 'settled', 'cancelled')),
  minutes_held bigint NOT NULL CHECK (minutes_held > 0),
  minutes_used bigint NOT NULL DEFAULT 0 CHECK (minutes_used >= 0),
  requested_at timestamptz NOT NULL,
  started_at timestamptz,
  settled_at timestamptz,
  updated_block bigint NOT NULL CHECK (updated_block >= 0),
  CHECK (minutes_used <= minutes_held)
);
-- The jobs of an order.
CREATE INDEX compute_jobs_order_id ON compute_jobs (order_id);
-- The operator asks again and again for the few jobs that still need something.
CREATE INDEX compute_jobs_unfinished ON compute_jobs (requested_at)
  WHERE status IN ('requested', 'running');
