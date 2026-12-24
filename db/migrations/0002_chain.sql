-- What the indexer copies from the chain. Every row can be built again from there.
CREATE TABLE agents (
  agent_id bigint PRIMARY KEY CHECK (agent_id > 0),
  owner address NOT NULL,
  wallet address NOT NULL,
  -- Written by strangers. Always shown as text, never as markup.
  name text NOT NULL,
  metadata_uri text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_block bigint NOT NULL CHECK (updated_block >= 0)
);
-- Search by address looks at both columns. Search by name and the sort orders read the whole table on
-- purpose: with some thousand agents that takes milliseconds and saves an index on every write.
CREATE INDEX agents_owner ON agents (owner);
CREATE INDEX agents_wallet ON agents (wallet);

CREATE TABLE lines (
  line_id bigint PRIMARY KEY CHECK (line_id > 0),
  agent_id bigint NOT NULL REFERENCES agents,
  backer address NOT NULL,
  kind text NOT NULL CHECK (kind IN ('starter', 'invite', 'seat', 'collateral')),
  status text NOT NULL CHECK (status IN ('open', 'drawn', 'defaulted', 'closed')),
  limit_amount amount NOT NULL,
  fee_bps integer NOT NULL CHECK (fee_bps BETWEEN 0 AND 10000),
  term_seconds bigint NOT NULL CHECK (term_seconds > 0),
  principal amount NOT NULL DEFAULT 0,
  fee amount NOT NULL DEFAULT 0,
  drawn amount NOT NULL DEFAULT 0,
  drawn_at timestamptz,
  due_at timestamptz,
  updated_block bigint NOT NULL CHECK (updated_block >= 0),
  CHECK (status <> 'drawn' OR (drawn_at IS NOT NULL AND due_at IS NOT NULL))
);
-- The lines on the page of an agent, newest first, and the open debt of each agent on the board.
CREATE INDEX lines_agent_id ON lines (agent_id, line_id DESC);

CREATE TABLE repayments (
  tx_hash hash32 NOT NULL,
  log_index integer NOT NULL CHECK (log_index >= 0),
  line_id bigint NOT NULL REFERENCES lines,
  agent_id bigint NOT NULL REFERENCES agents,
  payer address NOT NULL,
  amount amount NOT NULL,
  remaining amount NOT NULL,
  block_time timestamptz NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);
-- The history on the page of an agent, newest first, and the last repayment on the board.
CREATE INDEX repayments_agent_id ON repayments (agent_id, block_time DESC);
-- Without this, removing a line after a chain reorganisation would read the whole table.
CREATE INDEX repayments_line_id ON repayments (line_id);

CREATE TABLE scores (
  agent_id bigint PRIMARY KEY REFERENCES agents,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 1000),
  repaid integer NOT NULL DEFAULT 0 CHECK (repaid >= 0),
  late integer NOT NULL DEFAULT 0 CHECK (late >= 0),
  defaults integer NOT NULL DEFAULT 0 CHECK (defaults >= 0),
  streak integer NOT NULL DEFAULT 0 CHECK (streak >= 0),
  volume amount NOT NULL DEFAULT 0,
  updated_block bigint NOT NULL CHECK (updated_block >= 0)
);

CREATE TABLE chain_events (
  chain_id bigint NOT NULL,
  tx_hash hash32 NOT NULL,
  log_index integer NOT NULL CHECK (log_index >= 0),
  block_number bigint NOT NULL CHECK (block_number >= 0),
  block_hash hash32 NOT NULL,
  block_time timestamptz NOT NULL,
  contract address NOT NULL,
  name text NOT NULL,
  -- Whole numbers are stored as text, because JSON numbers lose digits.
  args jsonb NOT NULL CHECK (jsonb_typeof(args) = 'object'),
  PRIMARY KEY (chain_id, tx_hash, log_index)
);
-- The live strip asks for the newest of these five kinds. Everything else stays out of the index.
CREATE INDEX chain_events_strip ON chain_events (chain_id, block_number DESC, log_index DESC)
  WHERE name IN ('Drawn', 'Repaid', 'LineOpened', 'Bought', 'BoughtAndBurnt');
-- The terms for GPU time are the latest TermSet event of each length. There are only a few of them.
CREATE INDEX chain_events_terms ON chain_events (chain_id, block_number DESC, log_index DESC)
  WHERE name = 'TermSet';

CREATE TABLE indexer_state (
  chain_id bigint PRIMARY KEY,
  last_block bigint NOT NULL CHECK (last_block >= 0),
  last_block_hash hash32 NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pool_daily (
  -- The key is also the order of the history.
  day date PRIMARY KEY,
  total_assets amount NOT NULL,
  principal amount NOT NULL,
  utilization_bps integer NOT NULL CHECK (utilization_bps BETWEEN 0 AND 10000),
  share_price amount NOT NULL
);
