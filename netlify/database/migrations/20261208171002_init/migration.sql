-- Runway initial schema (handoff section 8).

CREATE TABLE teams (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  netlify_account_id    text NOT NULL UNIQUE,
  slug                  text NOT NULL,
  name                  text NOT NULL,
  plan                  text,
  monthly_allotment     integer,
  billing_period_start  date,
  billing_period_end    date,
  token_enc             text,          -- AES-GCM ciphertext, never plaintext
  is_demo               boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id          bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  netlify_site_id  text NOT NULL,
  name             text NOT NULL,
  url              text,
  UNIQUE (team_id, netlify_site_id)
);

CREATE TABLE team_daily (
  team_id             bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  day                 date NOT NULL,
  credits_used_total  numeric(12,2),
  by_meter            jsonb NOT NULL DEFAULT '{}',   -- deploys, bandwidth, requests, compute, ai
  balance_remaining   numeric(12,2),
  source              text NOT NULL CHECK (source IN ('api', 'derived', 'demo')),
  raw                 jsonb,
  fetched_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, day)
);

CREATE TABLE project_daily (
  project_id           bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  day                  date NOT NULL,
  prod_deploys         integer NOT NULL DEFAULT 0,
  deploy_credits       numeric(12,2) NOT NULL DEFAULT 0,
  agent_credits        numeric(12,2) NOT NULL DEFAULT 0,
  bandwidth_bytes      bigint,
  requests             bigint,
  compute_gbh          numeric(12,4),
  attributed_credits   numeric(12,2) NOT NULL DEFAULT 0,
  attribution_quality  text NOT NULL CHECK (attribution_quality IN ('exact', 'estimated', 'none')),
  raw                  jsonb,
  PRIMARY KEY (project_id, day)
);

CREATE TABLE anomalies (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id     bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  project_id  bigint REFERENCES projects(id) ON DELETE CASCADE,
  day         date NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('bot_spike', 'deploy_loop', 'burn_jump', 'ai_jump')),
  severity    text NOT NULL,
  evidence    jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX anomalies_team_day ON anomalies (team_id, day DESC);

CREATE TABLE summaries (
  team_id     bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  day         date NOT NULL,
  model       text NOT NULL,
  input_hash  text NOT NULL,
  text        text NOT NULL,
  validated   boolean NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, day)
);
