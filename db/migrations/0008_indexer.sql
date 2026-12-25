-- When the chain replaces a block, the indexer takes back what it copied from the old one.
GRANT DELETE ON chain_events TO cluzn_app;

-- How far the chain was when the indexer last wrote. The difference is how far it was behind.
ALTER TABLE indexer_state ADD COLUMN head_block bigint CHECK (head_block >= 0);

-- The history and the loans of one agent, newest first.
CREATE INDEX chain_events_agent
  ON chain_events (chain_id, (args->>'agentId'), block_number DESC, log_index DESC)
  WHERE args ? 'agentId';

-- The live strip leaves out everything below 1 USDG. Loans of a cent cost nothing, and thousands of them
-- would otherwise have to be read past.
DROP INDEX chain_events_strip;
CREATE INDEX chain_events_strip ON chain_events (chain_id, block_number DESC, log_index DESC)
  WHERE name IN ('Drawn', 'Repaid', 'LineOpened', 'Bought', 'BoughtAndBurnt')
    AND (CASE name
      WHEN 'LineOpened' THEN args->>'limit'
      WHEN 'Bought' THEN args->>'paid'
      WHEN 'BoughtAndBurnt' THEN args->>'usdgSpent'
      ELSE args->>'amount'
    END)::numeric >= 1000000;
