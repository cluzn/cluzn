-- The machines behind the jobs on the chain. The worker moves them from state to state, and each step
-- is saved before the next one, so that it can go on after a crash.
CREATE TABLE machines (
  job_id bigint PRIMARY KEY CHECK (job_id > 0),
  order_id bigint NOT NULL CHECK (order_id > 0),
  buyer address NOT NULL,
  gpu_name text NOT NULL CHECK (length(gpu_name) BETWEEN 1 AND 32),
  spec_hash hash32 NOT NULL,
  minutes_held integer NOT NULL CHECK (minutes_held > 0),
  requested_at timestamptz NOT NULL,
  -- "started" means started on the chain. "cancelled" means that the buyer took the job back.
  state text NOT NULL DEFAULT 'requested' CHECK (state IN (
    'requested', 'provisioning', 'ready', 'started', 'stopping', 'settled', 'failed', 'cancelled'
  )),
  provider text CHECK (provider IN ('manual', 'runpod', 'vast')),
  provider_id text CHECK (length(provider_id) BETWEEN 1 AND 128),
  -- Host, port and user. AES-256-GCM with FIELD_KEY, so the database never sees them.
  connection bytea,
  -- One sentence for the buyer and the operator. Never an answer of a provider as it came.
  problem text CHECK (length(problem) BETWEEN 1 AND 300),
  provisioning_at timestamptz,
  ready_at timestamptz,
  started_at timestamptz,
  stop_requested_at timestamptz,
  -- The last time the provider said that it runs.
  seen_at timestamptz,
  stopped_at timestamptz,
  minutes_used integer CHECK (minutes_used >= 0),
  -- Counts the changes. Whoever saves names the version they read, so nobody overwrites the other.
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (minutes_used <= minutes_held),
  CHECK (state <> 'failed' OR problem IS NOT NULL)
);
-- The worker and the operator page ask for these again and again.
CREATE INDEX machines_unfinished ON machines (job_id)
  WHERE state NOT IN ('settled', 'cancelled');

-- New prices wait here until the operator sends or dismisses them.
CREATE TABLE price_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gpu_id bigint NOT NULL CHECK (gpu_id > 0),
  gpu_name text NOT NULL CHECK (length(gpu_name) BETWEEN 1 AND 32),
  current_price amount NOT NULL CHECK (current_price > 0),
  proposed_price amount NOT NULL CHECK (proposed_price > 0),
  -- What the provider asks for an hour, in the same units.
  offer_price amount NOT NULL CHECK (offer_price > 0),
  provider text NOT NULL,
  margin_bps integer NOT NULL CHECK (margin_bps BETWEEN 0 AND 10000),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sent', 'dismissed', 'replaced')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by address,
  CHECK ((status = 'waiting') = (decided_at IS NULL)),
  CHECK (status NOT IN ('sent', 'dismissed') OR decided_by IS NOT NULL)
);
-- One waiting proposal for each model.
CREATE UNIQUE INDEX price_proposals_waiting ON price_proposals (gpu_id) WHERE status = 'waiting';

-- What the daily comparison of provider, database and chain found.
CREATE TABLE machine_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  provider text NOT NULL,
  differences jsonb NOT NULL CHECK (jsonb_typeof(differences) = 'array')
);

-- One row for each service of the worker: that it runs, and what it can do.
CREATE TABLE worker_state (
  name text PRIMARY KEY CHECK (name ~ '^[a-z_]+$'),
  -- Two workers at once would rent every machine twice. Only the holder may work.
  holder uuid NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  detail jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detail) = 'object')
);

GRANT SELECT, INSERT, UPDATE ON machines, price_proposals, worker_state TO cluzn_app;
GRANT SELECT, INSERT ON machine_checks TO cluzn_app;
