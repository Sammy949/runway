// The report page: A's reading order (sentence, note, sections), B's tiles and grid, C's planner.
import { useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Area, Line, ReferenceArea, ReferenceLine, ReferenceDot, XAxis, YAxis } from "recharts";
import type { Report } from "../lib/report/build.ts";
import type { Meter } from "../lib/domain/credits.ts";
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { onLink } from "./App.tsx";
import { AlertsLine, AlertsOffer } from "./alerts.tsx";
import { DAY, axisNum, balanceSeries, short } from "./report.tsx";
import { bytes, credits, fmtDate, rate } from "./format.ts";

/* ---------------- shared ---------------- */

// Categorical, fixed order, validated (dataviz validator, light, adjacent pairs): blue, orange, aqua, violet, magenta.
// Contrast vs white is under 3:1 for three slots, so every use carries a text label or legend with figures.
const METERS: { key: Meter; label: string; color: string; what: string }[] = [
  { key: "bandwidth", label: "Bandwidth", color: "#257de0", what: "data served to visitors" },
  { key: "requests", label: "Requests", color: "#f47230", what: "web requests, bots included" },
  { key: "compute", label: "Compute", color: "#00b894", what: "functions running" },
  { key: "deploys", label: "Deploys", color: "#6a4ce2", what: "production deploys, 15 each" },
  { key: "ai", label: "AI", color: "#ee7fac", what: "AI Gateway calls" },
];

function meterRows(r: Report) {
  const total = METERS.reduce((s, m) => s + (r.meters[m.key] ?? 0), 0);
  return METERS.map((m) => ({ ...m, credits: r.meters[m.key] ?? 0, share: total ? (r.meters[m.key] ?? 0) / total : 0 }))
    .filter((m) => m.credits >= 0.05)
    .sort((a, b) => b.credits - a.credits);
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Tall segmented bar: one whole split into parts, share printed where it fits, legend below with amounts. */
function MeterSplit({ report, legend = true }: { report: Report; legend?: boolean }) {
  const rows = meterRows(report);
  return (
    <div>
      <div className="flex h-7 gap-0.5" role="img" aria-label={rows.map((m) => `${m.label} ${pct(m.share)}`).join(", ")}>
        {rows.map((m) => (
          <div key={m.key} className="flex items-center justify-center overflow-hidden rounded text-xs font-medium text-white" style={{ width: `${m.share * 100}%`, background: m.color }}>
            {m.share >= 0.09 ? pct(m.share) : ""}
          </div>
        ))}
      </div>
      {legend && (
        <ul className="mt-5 grid gap-3 text-sm">
          {rows.map((m) => (
            <li key={m.key} className="flex items-baseline gap-2">
              <span className="size-2.5 shrink-0 translate-y-px rounded-sm" style={{ background: m.color }} aria-hidden="true" />
              <span className="font-medium">{m.label}</span>
              <span className="truncate text-muted-foreground">{m.what}</span>
              <span className="ml-auto tabular-nums">{credits(m.credits)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Ranked horizontal bars, top project emphasised, the rest in grey. */
function ProjectBars({ report, limit = 5 }: { report: Report; limit?: number }) {
  const rows = report.projects.filter((p, i) => i < 3 || p.share >= 0.005).slice(0, limit);
  const max = rows[0]?.credits ?? 1;
  const flagged = new Set(report.anomalies.map((a) => a.projectId).filter(Boolean));
  return (
    <ul className="space-y-3">
      {rows.map((p, i) => (
        <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1.5">
          <span className="truncate text-sm font-medium">
            {p.name}
            {flagged.has(p.id) && <span className="ml-2 text-xs font-normal text-muted-foreground"><span className="mr-1 inline-block size-1.5 -translate-y-px rounded-full bg-warning" aria-hidden="true" />changed overnight</span>}
          </span>
          <span className="text-sm tabular-nums">{credits(p.credits)} <span className="text-muted-foreground">· {pct(p.share)}</span></span>
          <div className="col-span-2 h-2 rounded-full bg-muted">
            <div className={i === 0 ? "h-2 rounded-full bg-primary" : "h-2 rounded-full bg-foreground/25"} style={{ width: `${Math.max(2, (p.credits / max) * 100)}%` }} />
          </div>
          <span className="col-span-2 -mt-0.5 text-xs text-muted-foreground">{p.deploys} production deploys · {bytes(p.bandwidthBytes)} served</span>
        </li>
      ))}
    </ul>
  );
}

const meterChartConfig = Object.fromEntries(METERS.map((m) => [m.key, { label: m.label, color: m.color }])) satisfies ChartConfig;

/** Daily credits stacked by meter, 2px gaps between segments. */
function DailyByMeter({ report, height = 200 }: { report: Report; height?: number }) {
  const present = meterRows(report).map((m) => m.key);
  const order = METERS.filter((m) => present.includes(m.key));
  const data = report.burn.map((d) => ({ date: d.date, live: d.live, ...Object.fromEntries(order.map((m) => [m.key, d.byMeter[m.key] ?? 0])) }));
  return (
    <div>
      <ChartContainer config={meterChartConfig} className="aspect-auto w-full" style={{ height }}>
        <BarChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={18} tickFormatter={(d, i) => (i === data.length - 1 ? "Today" : short(d))} />
          <YAxis tickLine={false} axisLine={false} width={36} tickFormatter={axisNum} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(d) => fmtDate(String(d))} formatter={(v, n) => (
            <span className="flex w-full items-center gap-2"><span className="size-2 rounded-sm" style={{ background: METERS.find((m) => m.key === n)?.color }} /><span className="text-muted-foreground">{METERS.find((m) => m.key === n)?.label}</span><span className="ml-auto font-medium tabular-nums">{credits(Number(v))}</span></span>
          )} />} />
          {order.map((m, i) => (
            <Bar key={m.key} dataKey={m.key} stackId="d" fill={m.color} stroke="var(--card)" strokeWidth={1} radius={i === order.length - 1 ? [3, 3, 0, 0] : 0} isAnimationActive={false} />
          ))}
        </BarChart>
      </ChartContainer>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {order.map((m) => <li key={m.key} className="flex items-center gap-1.5"><span className="size-2 rounded-sm" style={{ background: m.color }} aria-hidden="true" />{m.label}</li>)}
      </ul>
    </div>
  );
}

function Sparkline({ values, className = "" }: { values: number[]; className?: string }) {
  const max = Math.max(...values, 1);
  const w = 120, h = 32;
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${h - (v / max) * (h - 4) - 2}`);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={`h-8 w-full ${className}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts.slice(0, -1).join(" ")} fill="none" stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <polyline points={pts.slice(-2).join(" ")} fill="none" stroke="var(--primary)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Tile({ label, value, sub, danger, children }: { label: string; value: string; sub: string; danger?: boolean; children?: ReactNode }) {
  return (
    <Card className="gap-0 py-5">
      <CardContent>
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={`mt-1.5 line-clamp-2 text-xl font-semibold tracking-tight break-words sm:text-2xl ${danger ? "text-destructive" : ""}`}>{value}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
        {children}
      </CardContent>
    </Card>
  );
}

const balanceConfig = { actual: { label: "Credits left", color: "var(--chart-1)" }, projected: { label: "At this pace", color: "var(--chart-1)" }, target: { label: "To reach the reset", color: "var(--foreground)" } } satisfies ChartConfig;

/** Balance chart; optional `pace` overrides the forecast line, optional `target` draws the reset-safe line. */
function BalanceChart({ report, height = 220, pace, showTarget }: { report: Report; height?: number; pace?: number; showTarget?: boolean }) {
  const base = balanceSeries(report);
  const now = Date.parse(report.asOf), resetMs = base.resetMs, left = report.balance.available;
  const p = pace ?? ("burnPerDay" in report.forecast ? report.forecast.burnPerDay : 0);
  const pauseMs = p > 0 && now + (left / p) * DAY < resetMs ? now + (left / p) * DAY : null;
  const hist = base.points.filter((x) => x.actual !== undefined);
  const fut: { t: number; projected?: number; target?: number }[] = [];
  for (let t = now; t <= resetMs; t += DAY / 2) fut.push({ t, projected: Math.max(0, left - p * ((t - now) / DAY)), ...(showTarget ? { target: Math.max(0, left - (left / ((resetMs - now) / DAY)) * ((t - now) / DAY)) } : {}) });
  fut.push({ t: resetMs, projected: Math.max(0, left - p * ((resetMs - now) / DAY)), ...(showTarget ? { target: 0 } : {}) });
  const points = [...hist.map((x) => ({ ...x, ...(x.t === now ? { projected: left, target: showTarget ? left : undefined } : {}) })), ...fut.filter((x) => x.t > now)];
  return (
    <ChartContainer config={balanceConfig} className="aspect-auto w-full" style={{ height }}>
      <ComposedChart data={points} margin={{ top: 20, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        {pauseMs && <ReferenceArea x1={pauseMs} x2={resetMs} fill="var(--destructive)" fillOpacity={0.07} stroke="none" label={{ value: `Paused ${Math.round((resetMs - pauseMs) / DAY)} days`, position: "insideTop", fill: "var(--destructive)", fontSize: 12, offset: 8 }} />}
        <ReferenceLine x={now} stroke="var(--border)" />
        <XAxis dataKey="t" type="number" scale="time" domain={base.domain} ticks={base.ticks} tickLine={false} axisLine={false} tickMargin={8}
          tickFormatter={(t) => (t === resetMs ? `Reset ${short(new Date(t).toISOString())}` : short(new Date(t).toISOString()))} />
        <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={axisNum} domain={[0, "auto"]} />
        <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, pl) => fmtDate(new Date(Number(pl?.[0]?.payload?.t)).toISOString(), true)} formatter={(v, n) => (
          <span className="flex w-full justify-between gap-4"><span className="text-muted-foreground">{balanceConfig[n as keyof typeof balanceConfig]?.label}</span><span className="font-medium tabular-nums">{credits(Number(v))}</span></span>
        )} />} />
        <Area dataKey="actual" type="monotone" stroke="var(--color-actual)" strokeWidth={2} fill="var(--color-actual)" fillOpacity={0.08} isAnimationActive={false} />
        <Line dataKey="projected" type="linear" stroke="var(--color-projected)" strokeWidth={2} strokeDasharray="5 5" dot={false} isAnimationActive={false} />
        {showTarget && <Line dataKey="target" type="linear" stroke="var(--color-target)" strokeOpacity={0.6} strokeWidth={1.5} strokeDasharray="1 4" strokeLinecap="round" dot={false} isAnimationActive={false} />}
        {pauseMs && <ReferenceDot x={pauseMs} y={0} r={4} fill="var(--destructive)" stroke="var(--card)" strokeWidth={2} />}
      </ComposedChart>
    </ChartContainer>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">{sub}</p>
      {children}
    </section>
  );
}

/* ---------------- planner ---------------- */

export function Planner({ report }: { report: Report }) {
  const f = report.forecast;
  const now = Date.parse(report.asOf), resetMs = Date.parse(report.period.end), left = report.balance.available;
  const daysToReset = (resetMs - now) / DAY;
  const current = "burnPerDay" in f ? f.burnPerDay : 0;
  const safe = left / daysToReset;
  const usual = report.anomalies.find((a) => a.kind === "burn_jump")?.evidence.trailing_median;
  const presets = [
    { label: "This pace", value: current, note: "weighted to recent days" },
    ...(typeof usual === "number" && f.kind === "runs_out" ? [{ label: "A normal day", value: usual, note: "your usual before yesterday" }] : []),
    ...("meanPerDay" in f ? [{ label: "Period average", value: f.meanPerDay, note: "plain mean" }] : []),
    { label: "Reset-safe", value: safe, note: `lasts to ${fmtDate(report.period.end)}` },
  ];
  const max = Math.ceil(Math.max(current, ...presets.map((p) => p.value)) * 1.25);
  const [pace, setPace] = useState(current);
  const lasts = pace > 0 ? left / pace : Infinity;
  const ok = lasts >= daysToReset;
  const cut = current > 0 ? 1 - safe / current : 0;

  return (
    <div>
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-balance">
          {current > safe ? <>Spend under <span className="text-primary">{rate(safe)}</span> a day to reach the reset.</> : <>You're on course for the reset.</>}
        </h2>
        <p className="mt-1 mb-5 max-w-2xl text-sm text-muted-foreground text-pretty">
          {credits(left)} credits have to last {daysToReset.toFixed(1)} days, until {fmtDate(report.period.end)}. You're spending {rate(current)} a day{current > safe ? <>, so that's a {pct(cut)} cut.</> : "."}
        </p>
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="grid gap-6 border-b p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div>
            <label htmlFor="pace" className="text-sm font-medium">If the team spends</label>
            <div className="mt-1 flex items-baseline gap-2"><span className="text-3xl font-semibold tabular-nums">{rate(pace)}</span><span className="text-muted-foreground">credits a day</span></div>
            <input id="pace" type="range" min={0} max={max} step={0.1} value={pace} onChange={(e) => setPace(Number(e.target.value))} className="mt-3 w-full accent-[var(--primary)]" aria-valuetext={`${rate(pace)} credits a day`} />
            <div className="mt-3 flex flex-wrap gap-2">
              {presets.map((p) => (
                <button key={p.label} type="button" onClick={() => setPace(p.value)} aria-pressed={Math.abs(pace - p.value) < 0.05}
                  className="min-h-9 rounded-md border px-3 text-left text-sm transition-colors hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/5">
                  {p.label} <span className="text-muted-foreground tabular-nums">{rate(p.value)}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="sm:w-56 sm:text-right" aria-live="polite">
            <p className="text-sm text-muted-foreground">{ok ? "Credits last" : "Sites pause"}</p>
            <p className={`mt-1 text-3xl font-semibold tracking-tight ${ok ? "text-primary" : "text-destructive"}`}>{ok ? "to the reset" : fmtDate(new Date(now + lasts * DAY).toISOString())}</p>
            <p className="mt-1 text-sm text-muted-foreground">{ok ? (left - pace * daysToReset < 1 ? "with almost nothing to spare" : `${credits(left - pace * daysToReset)} spare on ${fmtDate(report.period.end)}`) : `paused ${Math.round(daysToReset - lasts)} days before the reset`}</p>
          </div>
        </div>
        <div className="bg-muted/30 px-2 pt-4 pb-2 sm:px-4">
          <BalanceChart report={report} pace={pace} showTarget height={240} />
          <p className="px-2 pb-2 text-xs text-muted-foreground"><span className="mr-1.5 inline-block w-5 border-t-2 border-dashed border-primary align-middle" />your chosen pace <span className="mr-1.5 ml-4 inline-block w-5 border-t-2 border-dotted border-foreground/60 align-middle" />the pace that lasts to the reset</p>
        </div>
      </Card>

    </div>
  );
}

/** Bolds the facts in a note (numbers with their units, dates, project names) so they stand out from the prose. */
const DATE_RE = String.raw`(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)`;
const NUM_RE = String.raw`\d+(?:,\d{3})*(?:\.\d+)?(?:%|x)?(?: credits(?: a day)?| GB| MB| KB| days?| requests)?`;
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function Highlighted({ text, names }: { text: string; names: string[] }) {
  const parts = [...names].filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRe);
  const re = new RegExp(`(${[...parts, DATE_RE, NUM_RE].join("|")})`, "g");
  return <>{text.split(re).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold whitespace-nowrap text-foreground">{part}</strong> : part))}</>;
}

/* ---------------- the report (A's reading order, B's tiles and grid, C's planner) ---------------- */

// No label for the offline fixture (local development only).
const noteLabel = (s: NonNullable<Report["summary"]>) =>
  s.model === "fixture" ? null
  : s.source === "ai" ? `Written by ${MODEL_NAMES[s.model ?? ""] ?? s.model ?? "AI"} through Netlify AI Gateway. Runway checked every number in it against the data.`
  : "Written from Runway's template.";
const MODEL_NAMES: Record<string, string> = { "claude-haiku-5-5": "Claude Haiku 5.5", "gpt-6-luna": "GPT-6 Luna" };

const planName = (p: string | null) => (p ? p.charAt(0).toUpperCase() + p.slice(1).replace(/_/g, " ") : null);

function StatusPill({ report }: { report: Report }) {
  const f = report.forecast;
  const red = "border-destructive/25 bg-destructive/10 text-destructive";
  const dot = (c: string) => <span className={`size-1.5 rounded-full ${c}`} aria-hidden="true" />;
  if (report.limits.kind === "stuck") return <Badge className={red}>{dot("bg-destructive")}Marked over limit</Badge>;
  if (report.limits.kind === "over_limit") return <Badge className={red}>{dot("bg-destructive")}Paused by Netlify</Badge>;
  if (report.limits.kind === "operational") return <Badge className="border-warning/40 bg-warning/15 text-foreground">{dot("bg-warning")}Deploys paused</Badge>;
  if (f.kind === "runs_out") return <Badge className={red}>{dot("bg-destructive")}Pauses in {f.daysLeft < 10 ? f.daysLeft.toFixed(1) : Math.round(f.daysLeft)} days</Badge>;
  if (f.kind === "no_data") return <Badge variant="outline">No usage yet</Badge>;
  return <Badge className="border-primary/25 bg-primary/10 text-primary">{dot("bg-primary")}On course</Badge>;
}

/** Shown when Netlify's own flags disagree with the balance, or when Netlify has paused the team. */
function LimitBanner({ report }: { report: Report }) {
  const l = report.limits;
  if (l.kind !== "stuck" && l.kind !== "over_limit") return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(l.message ?? ""); toast("Support message copied."); }
    catch { toast("Couldn't copy. Select the message below and copy it."); }
  };
  return (
    <section role="alert" className="mb-8 rounded-xl border border-destructive/30 bg-destructive/5 p-5 sm:p-6">
      <h2 className="font-semibold text-destructive">
        {l.kind === "stuck" ? <>Netlify still marks this team as over its limit, with {credits(report.balance.available)} credits left.</> : <>Netlify has paused this team for going over its limit.</>}
      </h2>
      <p className="mt-2 max-w-2xl text-sm text-pretty">
        {l.kind === "stuck"
          ? <>This usually happens after a reset or a top-up, and Netlify support can clear it. Sites or production deploys may stay paused until they do.{l.flaggedSites.length > 0 && <> Flagged: {l.flaggedSites.join(", ")}.</>}</>
          : <>Sites stay paused until credits reset on {fmtDate(report.period.end)} or credits are added.</>}
      </p>
      {l.message && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button onClick={copy} className="max-sm:h-11"><Copy />Copy support message</Button>
            <Button asChild variant="outline" className="bg-card max-sm:h-11"><a href="https://www.netlify.com/support/" target="_blank" rel="noreferrer">Open Netlify support<ExternalLink /></a></Button>
          </div>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">See the message</summary>
            <pre className="mt-2 overflow-x-auto rounded-md border bg-card p-3 text-xs leading-relaxed whitespace-pre-wrap">{l.message}</pre>
          </details>
        </>
      )}
      <AlertsOffer className="mt-3" label="Email me if Netlify flags the team again" />
    </section>
  );
}

/** Team line, headline sentence, the note and the four tiles. The landing page shows this on its own. */
export function ReportHeader({ report, preview = false }: { report: Report; preview?: boolean }) {
  const H = preview ? "h2" : "h1"; // the landing page has its own h1
  const f = report.forecast;
  const runsOut = f.kind === "runs_out";
  const pace = "burnPerDay" in f ? f.burnPerDay : 0;
  const top = report.projects[0];
  const usedShare = report.balance.total ? report.balance.used / report.balance.total : 0;
  const daysToReset = Math.max(0, (Date.parse(report.period.end) - Date.parse(report.asOf)) / DAY);
  return (
    <>
      {!preview && <LimitBanner report={report} />}
      <header className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{report.team.name}</span>
          {planName(report.team.plan) && <Badge variant="secondary">{planName(report.team.plan)}</Badge>}
          <StatusPill report={report} />
          {report.team.sample && !preview && <a href="/connect" onClick={onLink} className="text-sm font-medium text-primary hover:underline sm:ml-auto">Connect your own team</a>}
        </div>
        <H className="mt-4 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          {runsOut ? <>Sites pause <span className="text-destructive">{fmtDate(f.pauseAt)}</span>.</> : f.kind === "no_data" ? <>No usage yet this period.</> : <>Credits last until <span className="text-primary">{fmtDate(report.period.end)}</span>.</>}
        </H>
        {report.summary ? (
          <>
            <p className="mt-5 text-lg leading-relaxed text-pretty text-muted-foreground"><Highlighted text={report.summary.text} names={report.projects.map((p) => p.name)} /></p>
            {noteLabel(report.summary) && <p className="mt-2 text-xs text-muted-foreground">{noteLabel(report.summary)}</p>}
          </>
        ) : <p className="mt-5 text-lg">{report.headline}</p>}
        {!preview && <AlertsLine urgent={runsOut} />}
      </header>

      <div className="mt-10 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Credits left" value={credits(report.balance.available)} sub={`of ${credits(report.balance.total)} this period`}>
          <div className="mt-3 h-2 rounded-full bg-primary/15" role="img" aria-label={`${pct(usedShare)} used`}><div className={usedShare > 0.85 ? "h-2 rounded-full bg-destructive" : "h-2 rounded-full bg-primary"} style={{ width: `${Math.min(100, usedShare * 100)}%` }} /></div>
          <p className="mt-2 text-xs text-muted-foreground">{report.limits.deploysLeft === 0 ? "Not enough for a production deploy" : `Enough for ${report.limits.deploysLeft} production deploy${report.limits.deploysLeft === 1 ? "" : "s"}`}</p>
        </Tile>
        <Tile label="Burn rate" value={rate(pace)} sub="credits a day, weighted to recent days">
          <Sparkline values={report.burn.filter((d) => !d.live).map((d) => d.total)} className="mt-2" />
        </Tile>
        <Tile label="Credits reset" value={fmtDate(report.period.end)} sub={`in ${Math.round(daysToReset)} days`} />
        <Tile label="Biggest project" value={top?.name ?? "None yet"} sub={top ? `${credits(top.credits)} credits, ${pct(top.share)} of use` : "No deploys or bandwidth yet"} />
      </div>
    </>
  );
}

export function ReportView({ report }: { report: Report }) {
  return (
    <div className="pt-8">
      <ReportHeader report={report} />

      <div className="mt-14 space-y-14">
        <section><Planner report={report} /></section>
        <Section title="What's using credits" sub={`${credits(report.balance.used)} used since ${fmtDate(report.period.start)}, by meter`}>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <Card><CardHeader><CardTitle>This period</CardTitle></CardHeader><CardContent><MeterSplit report={report} /></CardContent></Card>
            <Card><CardHeader><CardTitle>Day by day</CardTitle><CardDescription>The last two weeks</CardDescription></CardHeader><CardContent><DailyByMeter report={report} /></CardContent></Card>
          </div>
        </Section>
        <section>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
            <Card>
              <CardHeader><CardTitle>Which projects</CardTitle><CardDescription>Production deploys and bandwidth, the costs Netlify splits by project</CardDescription></CardHeader>
              <CardContent>
                <ProjectBars report={report} limit={6} />
                {report.unattributed.credits >= 0.5 && <p className="mt-5 border-t pt-4 text-sm text-muted-foreground">{credits(report.unattributed.credits)} more credits are team-wide (requests, compute, AI). Netlify doesn't split those by project.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Overnight</CardTitle><CardDescription>The latest day against the week before</CardDescription></CardHeader>
              <CardContent>
                <ul className="space-y-3 text-sm">
                  {report.anomalies.map((a, i) => (
                    <li key={i} className="flex gap-2.5"><span className={a.severity === "high" ? "mt-1.5 size-2 shrink-0 rounded-full bg-destructive" : "mt-1.5 size-2 shrink-0 rounded-full bg-warning"} aria-hidden="true" /><span className="text-pretty">{a.text}</span></li>
                  ))}
                  {report.anomalies.length === 0 && <li className="text-muted-foreground">Nothing unusual yesterday.</li>}
                </ul>
                {report.anomalies.length > 0 && <AlertsOffer className="mt-4 border-t pt-3" label="Get the next jump by email" />}
              </CardContent>
            </Card>
          </div>
        </section>
      </div>
    </div>
  );
}
