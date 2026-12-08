-- Sessions (paste-a-PAT connect), per-project hourly requests (Netlify keeps only 24h), snapshot state, traffic_spike.

CREATE TABLE sessions (
  id_hash     text PRIMARY KEY,               -- sha256 of the cookie value; the cookie itself is never stored
  team_id     bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_team ON sessions (team_id);

CREATE TABLE project_hourly (
  project_id  bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  hour        timestamptz NOT NULL,
  requests    integer NOT NULL,
  by_status   jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (project_id, hour)
);

ALTER TABLE teams
  ADD COLUMN snapshot_status text NOT NULL DEFAULT 'idle' CHECK (snapshot_status IN ('idle', 'queued', 'running', 'ok', 'error')),
  ADD COLUMN snapshot_error text,
  ADD COLUMN snapshot_started_at timestamptz,
  ADD COLUMN last_snapshot_at timestamptz,
  ADD COLUMN project_data_through date,          -- last UTC day with per-project data fetched
  ADD COLUMN balance_used numeric(12,4),
  ADD COLUMN balance_available numeric(12,4),
  ADD COLUMN balance_total numeric(12,4),
  ADD COLUMN in_operational_mode boolean NOT NULL DEFAULT false;

ALTER TABLE projects ADD COLUMN hosts text[] NOT NULL DEFAULT '{}';

ALTER TABLE anomalies DROP CONSTRAINT anomalies_kind_check;
ALTER TABLE anomalies ADD CONSTRAINT anomalies_kind_check
  CHECK (kind IN ('bot_spike', 'traffic_spike', 'deploy_loop', 'burn_jump', 'ai_jump'));
-- One row per finding; re-running a snapshot updates it instead of duplicating.
CREATE UNIQUE INDEX anomalies_unique ON anomalies (team_id, COALESCE(project_id, 0), day, kind);

ALTER TABLE team_daily DROP CONSTRAINT team_daily_source_check;
ALTER TABLE team_daily ADD CONSTRAINT team_daily_source_check CHECK (source IN ('api', 'live', 'derived', 'demo'));

-- Small teams burn fractions of a credit a day: two decimals rounds them to zero.
ALTER TABLE team_daily
  ALTER COLUMN credits_used_total TYPE numeric(14,6),
  ALTER COLUMN balance_remaining TYPE numeric(14,6);
ALTER TABLE project_daily
  ALTER COLUMN deploy_credits TYPE numeric(14,6),
  ALTER COLUMN agent_credits TYPE numeric(14,6),
  ALTER COLUMN attributed_credits TYPE numeric(14,6);
