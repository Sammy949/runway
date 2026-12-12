import { expect, test } from "bun:test";
import { readState, refreshDecision, type SnapshotRow } from "./read-state.ts";

const NOW = Date.parse("2026-12-12T22:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const row = (r: Partial<SnapshotRow>): SnapshotRow => ({ snapshot_status: "running", snapshot_started_at: ago(1), snapshot_error: null, last_snapshot_at: null, ...r });

test("first read in progress: balance may be saved, but the report waits", () => {
  expect(readState(row({}), NOW)).toEqual({ kind: "reading" });
  expect(readState(row({ snapshot_status: "queued", snapshot_started_at: null }), NOW)).toEqual({ kind: "reading" });
});

test("first read failed: error, or still running after 10 minutes", () => {
  expect(readState(row({ snapshot_status: "error", snapshot_error: "Netlify API 429" }), NOW)).toEqual({ kind: "failed", error: "Netlify API 429" });
  expect(readState(row({ snapshot_started_at: ago(11) }), NOW)).toEqual({ kind: "failed", error: null });
  expect(readState(row({ snapshot_status: "queued", snapshot_started_at: ago(11) }), NOW).kind).toBe("failed");
  expect(readState(row({ snapshot_started_at: ago(9) }), NOW).kind).toBe("reading");
});

test("once a read has finished, later failures don't hide the report", () => {
  expect(readState(row({ last_snapshot_at: ago(60), snapshot_status: "error" }), NOW)).toEqual({ kind: "ready" });
  expect(readState(row({ last_snapshot_at: ago(60), snapshot_started_at: ago(30) }), NOW)).toEqual({ kind: "ready" });
});

test("refresh: under 5 minutes is 'recent', not an error; failed first read retries at once", () => {
  expect(refreshDecision(row({ snapshot_status: "ok", last_snapshot_at: ago(1), snapshot_started_at: ago(2) }), NOW)).toEqual({ action: "recent" });
  expect(refreshDecision(row({ snapshot_status: "ok", last_snapshot_at: ago(1), snapshot_started_at: ago(6) }), NOW)).toEqual({ action: "queue" });
  expect(refreshDecision(row({ snapshot_status: "running", snapshot_started_at: ago(2) }), NOW)).toEqual({ action: "busy" });
  expect(refreshDecision(row({ snapshot_status: "error", snapshot_started_at: ago(1) }), NOW)).toEqual({ action: "queue" });
  expect(refreshDecision(row({ snapshot_status: "running", snapshot_started_at: ago(12) }), NOW)).toEqual({ action: "queue" });
  // A later refresh that errors (report already shown) keeps the 5-minute limit.
  expect(refreshDecision(row({ snapshot_status: "error", last_snapshot_at: ago(60), snapshot_started_at: ago(2) }), NOW)).toEqual({ action: "recent" });
});
