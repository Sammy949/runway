-- Opt-in email alerts. The address is stored encrypted like the token; the team's row deletion removes everything.
ALTER TABLE teams
  ADD COLUMN alert_email_enc text,
  ADD COLUMN alert_test_at timestamptz;

-- One row per alert sent, so each alert goes out once. key identifies the event, e.g. runway7:<period start>.
CREATE TABLE alerts_sent (
  team_id     bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  key         text NOT NULL,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  message_id  text,
  PRIMARY KEY (team_id, key)
);
