-- The API and the worker sign in as cluzn_app. It can use the tables and change nothing about them.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'cluzn_app') THEN
    -- Without a password nobody can sign in. It is set by hand and never stands in a file.
    CREATE ROLE cluzn_app LOGIN NOCREATEDB NOCREATEROLE;
  END IF;
  -- Roles made on the Roles page of the Neon console are administrators, whatever is granted below.
  IF EXISTS (
    SELECT FROM pg_roles
    WHERE rolname = 'cluzn_app' AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls)
  ) OR EXISTS (
    SELECT FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
    WHERE r.rolname = 'cluzn_app'
  ) THEN
    RAISE EXCEPTION 'cluzn_app has administrator rights. Delete it and create it in the SQL editor.';
  END IF;
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO cluzn_app', current_database());
END
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON DOMAIN address, hash32, amount, digest FROM PUBLIC;
-- The same for everything a later migration adds.
ALTER DEFAULT PRIVILEGES REVOKE ALL ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES REVOKE ALL ON TYPES FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO cluzn_app;
-- One by one, so that a new table is out of reach until its own migration grants it.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  users, auth_nonces, sessions, api_keys,
  agents, lines, repayments, scores, indexer_state, pool_daily,
  gpu_models, gpu_price_history, compute_orders, compute_specs, compute_jobs,
  ai_threads, ai_messages, rate_limits
TO cluzn_app;
-- History is added to and read, never changed.
GRANT SELECT, INSERT ON chain_events, audit_log TO cluzn_app;
