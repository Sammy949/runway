-- AI summary for the public sample team. One row per day; reused until the sample's facts change.
CREATE TABLE sample_summaries (
  day         date PRIMARY KEY,
  model       text NOT NULL,
  input_hash  text NOT NULL,
  text        text NOT NULL,
  validated   boolean NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
