-- Agents that ask for a first line from the treasury. The operator reviews them one by one.
CREATE TABLE starter_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id bigint NOT NULL CHECK (agent_id > 0),
  -- Owner or signing wallet of the agent, checked on the chain when the request came in.
  wallet address NOT NULL,
  -- Written by strangers. Always shown as text, never as markup.
  purpose text NOT NULL CHECK (length(purpose) BETWEEN 20 AND 1000),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'granted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by address,
  -- What the operator answers to a request that is declined.
  answer text CHECK (length(answer) BETWEEN 1 AND 500),
  CHECK ((status = 'waiting') = (decided_at IS NULL)),
  CHECK ((decided_at IS NULL) = (decided_by IS NULL)),
  CHECK (status <> 'declined' OR answer IS NOT NULL)
);
-- One request at a time for each agent, also when two arrive together.
CREATE UNIQUE INDEX starter_requests_waiting ON starter_requests (agent_id) WHERE status = 'waiting';
-- The latest request on the page of its owner, and the list of the operator.
CREATE INDEX starter_requests_agent_id ON starter_requests (agent_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON starter_requests TO cluzn_app;
