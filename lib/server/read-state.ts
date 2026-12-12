// Has Runway finished reading this team at least once? The report is only shown after a full read:
// the snapshot saves the balance early, so a half-finished first read would otherwise show a half-built page.

export const FIRST_READ_TIMEOUT_MS = 10 * 60_000;
export const REFRESH_INTERVAL_MS = 5 * 60_000;

export type SnapshotRow = {
  snapshot_status: string;
  snapshot_started_at: string | Date | null;
  snapshot_error: string | null;
  last_snapshot_at: string | Date | null;
};

export type ReadState =
  | { kind: "ready" }
  | { kind: "reading" }
  | { kind: "failed"; error: string | null };

const ms = (v: string | Date | null) => (v === null ? null : v instanceof Date ? v.getTime() : Date.parse(v));

export function readState(t: SnapshotRow, now = Date.now()): ReadState {
  if (ms(t.last_snapshot_at) !== null) return { kind: "ready" };
  if (t.snapshot_status === "error") return { kind: "failed", error: t.snapshot_error };
  const started = ms(t.snapshot_started_at);
  if (started !== null && now - started > FIRST_READ_TIMEOUT_MS) return { kind: "failed", error: null };
  return { kind: "reading" };
}

export type RefreshDecision = { action: "queue" } | { action: "busy" } | { action: "recent" };

/** What POST /api/refresh does. A first read that failed can be retried at once; otherwise one refresh per 5 minutes. */
export function refreshDecision(t: SnapshotRow, now = Date.now()): RefreshDecision {
  if (readState(t, now).kind === "failed") return { action: "queue" };
  const started = ms(t.snapshot_started_at) ?? 0;
  if ((t.snapshot_status === "running" || t.snapshot_status === "queued") && now - started < 15 * 60_000) return { action: "busy" };
  if (now - started < REFRESH_INTERVAL_MS) return { action: "recent" };
  return { action: "queue" };
}
