-- Rescue plans: what the model proposed and what Runway's simulator made of it. One row per team per day
-- (team_id NULL = the public sample team). Reused while the facts are unchanged; `calls` caps model calls a day.
CREATE TABLE plans (
  team_id     bigint REFERENCES teams(id) ON DELETE CASCADE,
  day         date NOT NULL,
  model       text,
  input_hash  text NOT NULL,
  result      jsonb NOT NULL,
  calls       integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX plans_team_day ON plans (COALESCE(team_id, 0), day);
