-- Keep the exact reset instant Netlify reports (midnight Pacific), not a date that drifts with the reader's timezone.
-- Existing rows become midnight UTC on the stored date; the next snapshot overwrites them with the exact time.
ALTER TABLE teams
  ALTER COLUMN billing_period_start TYPE timestamptz USING billing_period_start::timestamp AT TIME ZONE 'UTC',
  ALTER COLUMN billing_period_end   TYPE timestamptz USING billing_period_end::timestamp AT TIME ZONE 'UTC';
