const DAY = 86_400_000;

/** "Thu 11 Dec" (date-only strings are calendar days, shown as-is); withTime adds the viewer's local hour. */
export function fmtDate(v: string, withTime = false): string {
  if (!v) return "";
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(v);
  const d = new Date(dateOnly ? `${v}T12:00:00Z` : v);
  // Dates are UTC everywhere (the AI note's facts are too), so the page and the note never disagree by a day.
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", ...(dateOnly || !withTime ? { timeZone: "UTC" } : {}) };
  const s = d.toLocaleDateString("en-GB", opts).replace(",", "");
  if (!withTime) return s;
  return `${s}, ${d.toLocaleTimeString("en-GB", { hour: "numeric", hour12: true }).replace(" ", "")}`;
}

export const credits = (c: number) => (c >= 100 ? Math.round(c).toLocaleString("en-US") : c >= 10 ? c.toFixed(1) : c > 0 && c < 0.01 ? "<0.01" : c.toFixed(2));
/** Per-day rates: small teams burn fractions of a credit, so keep two decimals below 1. */
export const rate = (v: number) => (v > 0 && v < 0.01 ? "<0.01" : v < 1 ? v.toFixed(2) : v.toFixed(1));

export function bytes(b: number) {
  if (b >= 2 ** 30) return `${(b / 2 ** 30).toFixed(1)} GB`;
  if (b >= 2 ** 20) return `${(b / 2 ** 20).toFixed(0)} MB`;
  return `${Math.max(0, Math.round(b / 1024))} KB`;
}

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const m = Math.round((now - Date.parse(iso)) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return `${Math.round((now - Date.parse(iso)) / DAY)} days ago`;
}
