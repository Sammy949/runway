-- Netlify's over-limit flags as of the last snapshot (undocumented account fields), and when Runway first saw any.
ALTER TABLE teams
  ADD COLUMN usages_exceeded jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN sites_with_usage_exceeded jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN limits_exceeded jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN flags_seen_at timestamptz;
