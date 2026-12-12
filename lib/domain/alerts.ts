// Which email alerts a report calls for, and what the email says. Deterministic: the report decides.
// Each alert has a key naming the event; an alert whose key was already sent is never sent again.

import type { Report } from "../report/build.ts";

export type AlertKind = "stuck" | "paused" | "runway" | "spike";
export type Alert = {
  kind: AlertKind;
  key: string; // the event; sent once
  alsoMarks: string[]; // lesser alerts this one makes redundant (3 days left covers 7 days left)
  line: string; // one fact for the email
};

export const RUNWAY_THRESHOLDS = [3, 7] as const; // days of credits left

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
const round = (n: number) => Math.round(n).toLocaleString("en-US");

export function alertsFor(r: Report): Alert[] {
  const out: Alert[] = [];
  const period = r.period.start.slice(0, 10);
  const l = r.limits;
  if (l.kind === "stuck") {
    out.push({
      kind: "stuck", key: `stuck:${(l.flags.seenAt ?? r.asOf).slice(0, 10)}`, alsoMarks: [],
      line: `Netlify marks ${r.team.name} as over its usage limit, but it has ${round(l.available)} of ${round(r.balance.total)} credits left.`,
    });
  } else if (l.kind === "over_limit") {
    out.push({ kind: "paused", key: `paused:${period}`, alsoMarks: [], line: `${r.team.name} is out of credits and Netlify has paused its sites until ${day(r.period.end)}.` });
  }
  const f = r.forecast;
  if (f.kind === "runs_out" && l.kind !== "over_limit") {
    const t = RUNWAY_THRESHOLDS.find((n) => f.daysLeft <= n);
    if (t !== undefined) {
      const left = f.daysLeft < 1 ? "less than a day" : `${Math.floor(f.daysLeft)} day${Math.floor(f.daysLeft) === 1 ? "" : "s"}`;
      out.push({
        kind: "runway", key: `runway${t}:${period}`, alsoMarks: RUNWAY_THRESHOLDS.filter((n) => n > t).map((n) => `runway${n}:${period}`),
        line: `At ${f.burnPerDay.toFixed(1)} credits a day, the last ${round(f.remaining)} credits run out ${day(f.pauseAt)}, in ${left}. They reset ${day(f.resetsAt)}.`,
      });
    }
  }
  for (const a of r.anomalies) {
    out.push({ kind: "spike", key: `spike:${a.kind}:${a.projectId ?? "team"}:${a.day}`, alsoMarks: [], line: a.text });
  }
  return out;
}

/** Alerts not sent before. */
export const unsent = (alerts: Alert[], sent: Set<string>) => alerts.filter((a) => !sent.has(a.key));

export type Email = { subject: string; text: string; html: string };

export function alertSubject(r: Report, alerts: Alert[]): string {
  const k = alerts[0]?.kind;
  if (k === "stuck") return `Netlify still marks ${r.team.name} as over its limit`;
  if (k === "paused") return `${r.team.name}: sites are paused until ${day(r.period.end)}`;
  if (k === "runway" && r.forecast.kind === "runs_out") return `${r.team.name}: sites pause ${day(r.forecast.pauseAt)}`;
  return `${r.team.name}: unusual usage ${alerts.length > 1 ? `(${alerts.length} findings)` : "overnight"}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The email for a set of new alerts (most serious first), or a test email when `test` is set. */
export function alertEmail(r: Report, alerts: Alert[], links: { report: string; unsubscribe: string }, test = false): Email {
  const subject = test ? `Runway test: alerts for ${r.team.name} are on` : alertSubject(r, alerts);
  const intro = test
    ? `Alerts for ${r.team.name} are on. Runway checks once a day and emails this address when credits are about to run out, a project's usage jumps, or Netlify marks the team over its limit. At most one email a day.`
    : null;
  const facts = test ? [] : alerts.map((a) => a.line);
  const note = r.summary?.text ?? null;
  const support = !test && alerts.some((a) => a.kind === "stuck") ? r.limits.message : null;
  const footer = `You get this because someone turned on Runway alerts for ${r.team.name}.`;

  const text = [
    intro,
    facts.length ? facts.map((f) => `- ${f}`).join("\n") : null,
    note,
    support ? `A support message you can send to Netlify:\n\n${support}` : null,
    `Open the report: ${links.report}`,
    `${footer}\nTurn alerts off: ${links.unsubscribe}`,
  ].filter(Boolean).join("\n\n");

  const p = (s: string, style = "") => `<p style="margin:0 0 16px;${style}">${esc(s)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f8f9;color:#14201f;font:15px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 20px;font-weight:600;color:#14201f">Runway</p>
${intro ? p(intro) : ""}
${facts.length ? `<ul style="margin:0 0 16px;padding-left:20px">${facts.map((f) => `<li style="margin:0 0 8px">${esc(f)}</li>`).join("")}</ul>` : ""}
${note ? p(note, "color:#4a5856") : ""}
${support ? `<p style="margin:0 0 8px;font-weight:600">A support message you can send to Netlify</p><pre style="margin:0 0 16px;padding:12px;background:#f6f8f9;border-radius:8px;white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace">${esc(support)}</pre>` : ""}
<p style="margin:24px 0"><a href="${esc(links.report)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#0b6b66;color:#fff;text-decoration:none;font-weight:600">Open the report</a></p>
<p style="margin:0;font-size:13px;color:#5b6866">${esc(footer)} <a href="${esc(links.unsubscribe)}" style="color:#5b6866">Turn alerts off</a></p>
</div></body></html>`;
  return { subject, text, html };
}
