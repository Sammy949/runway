import { useState } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceArea, ReferenceLine, XAxis, YAxis } from "recharts";
import { RefreshCw, MoreHorizontal, ExternalLink } from "lucide-react";
import type { Report } from "../lib/report/build.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ago, bytes, credits, fmtDate, rate } from "./format.ts";

const DAY = 86_400_000;
const short = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/* ---------------- Verdict + balance chart (the signature) ---------------- */

type Point = { t: number; actual?: number; projected?: number };

/** Balance over real time: history walked back from the live balance, then the forecast line to the pause (or reset). */
function balanceSeries(r: Report) {
  const f = r.forecast;
  const now = Date.parse(r.asOf);
  const resetMs = Date.parse(r.period.end);
  const periodStart = Date.parse(r.period.start);
  const live = r.burn.filter((d) => d.live).reduce((s, d) => s + d.total, 0);
  let bal = r.balance.available + live; // balance at the end of yesterday
  const points: Point[] = [];
  for (const d of r.burn.filter((x) => !x.live).reverse()) {
    const endOfDay = Date.parse(`${d.date}T00:00:00Z`) + DAY;
    if (endOfDay < periodStart) break;
    points.unshift({ t: endOfDay, actual: Math.max(0, bal) });
    bal += d.total;
  }
  points.push({ t: now, actual: r.balance.available, projected: r.balance.available });
  const burn = "burnPerDay" in f ? f.burnPerDay : 0;
  const pauseMs = f.kind === "runs_out" ? Date.parse(f.pauseAt) : null;
  const stop = pauseMs ?? resetMs;
  for (let t = now + DAY; t < stop; t += DAY) points.push({ t, projected: Math.max(0, r.balance.available - burn * ((t - now) / DAY)) });
  if (pauseMs) points.push({ t: pauseMs, projected: 0 }, { t: resetMs, projected: 0 });
  else points.push({ t: resetMs, projected: Math.max(0, r.balance.available - burn * ((resetMs - now) / DAY)) });
  const first = points[0].t;
  const span = resetMs - first;
  const step = Math.max(1, Math.round(span / DAY / 6)) * DAY;
  const ticks: number[] = [];
  for (let t = Date.parse(new Date(first).toISOString().slice(0, 10)) + DAY; t < resetMs - step / 2; t += step) ticks.push(t);
  ticks.push(resetMs);
  return { points, pauseMs, resetMs, ticks, domain: [first, resetMs] as [number, number] };
}

const axisNum = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v)));

const balanceConfig = {
  actual: { label: "Credits left", color: "var(--chart-1)" },
  projected: { label: "At this pace", color: "var(--chart-1)" },
} satisfies ChartConfig;

export function Verdict({ report }: { report: Report }) {
  const f = report.forecast;
  const runsOut = f.kind === "runs_out";
  const pace = "burnPerDay" in f ? f.burnPerDay : 0;
  const { points, pauseMs, resetMs, ticks, domain } = balanceSeries(report);
  const tone = !runsOut ? "ok" : f.daysLeft < 3 ? "urgent" : f.daysLeft < 7 ? "warn" : "ok";

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <div className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
            <span className={tone === "urgent" ? "size-2 rounded-full bg-destructive" : tone === "warn" ? "size-2 rounded-full bg-warning" : "size-2 rounded-full bg-primary"} aria-hidden="true" />
            {runsOut ? "Sites pause in" : "Credits last until the reset"}
          </div>
          {runsOut ? (
            <p className="text-6xl font-semibold tracking-tight sm:text-7xl">
              {f.daysLeft < 10 ? f.daysLeft.toFixed(1) : Math.round(f.daysLeft)}
              <span className="ml-3 text-2xl font-medium text-muted-foreground sm:text-3xl">days</span>
            </p>
          ) : (
            <p className="text-6xl font-semibold tracking-tight sm:text-7xl">{fmtDate(report.period.end)}</p>
          )}
          <h1 className="mt-4 max-w-xl text-lg font-medium text-balance">{report.headline}</h1>
          {report.summary && <Note summary={report.summary} />}
        </div>
        <dl className="grid grid-cols-3 gap-4 text-sm sm:gap-6 lg:min-w-[420px]">
          <Stat label="Credits left" value={credits(report.balance.available)} sub={`of ${credits(report.balance.total)}`} />
          <Stat label="Burn rate" value={rate(pace)} sub="credits a day" hint="Weighted toward the last few days. Plain 7-day average shown in Daily credits." />
          <Stat label={runsOut ? "Sites pause" : "Credits reset"} value={runsOut ? fmtDate(f.pauseAt) : fmtDate(report.period.end)} sub={runsOut ? `reset ${fmtDate(report.period.end)}` : "new allowance"} strong={runsOut} />
        </dl>
      </div>
      <div className="border-t bg-muted/30 px-2 pt-4 pb-2 sm:px-4">
        <ChartContainer config={balanceConfig} className="aspect-auto h-[220px] w-full">
          <ComposedChart data={points} margin={{ top: 20, right: 12, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="fillBal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-actual)" stopOpacity={0.18} />
                <stop offset="100%" stopColor="var(--color-actual)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            {pauseMs && (
              <ReferenceArea x1={pauseMs} x2={resetMs} fill="var(--destructive)" fillOpacity={0.07} stroke="none"
                label={{ value: `Sites paused ${Math.round((resetMs - pauseMs) / DAY)} days`, position: "insideTop", fill: "var(--destructive)", fontSize: 12, offset: 8 }} />
            )}
            <XAxis dataKey="t" type="number" scale="time" domain={domain} ticks={ticks} tickLine={false} axisLine={false} tickMargin={8}
              tickFormatter={(t) => (t === resetMs ? `Reset ${short(new Date(t).toISOString())}` : short(new Date(t).toISOString()))} />
            <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={axisNum} domain={[0, "auto"]} />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => fmtDate(new Date(Number(p?.[0]?.payload?.t)).toISOString(), true)} formatter={(v, n) => (
              <span className="flex w-full justify-between gap-4"><span className="text-muted-foreground">{n === "actual" ? "Credits left" : "At this pace"}</span><span className="font-medium">{credits(Number(v))}</span></span>
            )} />} />
            <Area dataKey="actual" type="monotone" stroke="var(--color-actual)" strokeWidth={2} fill="url(#fillBal)" isAnimationActive={false} />
            <Line dataKey="projected" type="linear" stroke="var(--color-projected)" strokeWidth={2} strokeDasharray="5 5" dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ChartContainer>
      </div>
    </Card>
  );
}

const MODEL_NAMES: Record<string, string> = { "claude-haiku-5-5": "Claude Haiku 5.5", "gpt-6-luna": "GPT-6 Luna", fixture: "offline fixture" };

function Note({ summary }: { summary: NonNullable<Report["summary"]> }) {
  const ai = summary.source === "ai";
  const model = summary.model ? MODEL_NAMES[summary.model] ?? summary.model : null;
  return (
    <div className="mt-4 max-w-xl border-l-2 border-primary/30 pl-4">
      <p className="text-sm leading-relaxed text-pretty">{summary.text}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {summary.model === "fixture" ? "Offline fixture text for local development. No AI was called."
          : ai ? <>Written by {model} through Netlify AI Gateway. Runway checked every number in it against the data.</>
          : "Written from Runway's template."}
      </p>
    </div>
  );
}

function Stat({ label, value, sub, hint, strong }: { label: string; value: string; sub: string; hint?: string; strong?: boolean }) {
  const dt = <dt className="text-muted-foreground">{label}</dt>;
  return (
    <div className="min-w-0">
      {hint ? (
        <Tooltip>
          <TooltipTrigger asChild><dt className="w-fit cursor-help text-muted-foreground underline decoration-dotted underline-offset-4" tabIndex={0}>{label}</dt></TooltipTrigger>
          <TooltipContent className="max-w-56">{hint}</TooltipContent>
        </Tooltip>
      ) : dt}
      <dd className={`mt-1 text-lg font-semibold tracking-tight whitespace-nowrap sm:text-xl ${strong ? "text-destructive" : ""}`}>{value}</dd>
      <dd className="text-xs text-muted-foreground sm:text-sm">{sub}</dd>
    </div>
  );
}

/* ---------------- Projects ---------------- */

export function Projects({ report }: { report: Report }) {
  const rest = report.unattributed;
  const used = report.balance.used;
  const restParts = [
    ...Object.entries(rest.byMeter).map(([k, v]) => `${k} ${credits(v ?? 0)}`),
    ...(rest.notItemised >= 0.01 ? [`today ${credits(rest.notItemised)}, not itemised yet`] : []),
  ].join(" · ");
  const rows = report.projects.slice(0, 8);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where the credits went</CardTitle>
        <CardDescription>{credits(used)} credits since {fmtDate(report.period.start)}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 && rest.credits < 0.01 ? (
          <p className="text-sm text-muted-foreground">No credits used this period yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs font-normal text-muted-foreground">Project</TableHead>
                <TableHead className="text-right text-xs font-normal text-muted-foreground">Credits</TableHead>
                <TableHead className="hidden w-[38%] text-xs font-normal text-muted-foreground sm:table-cell">Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="max-w-0">
                    <div className="truncate font-medium">
                      {p.url ? <a className="hover:underline" href={p.url} target="_blank" rel="noreferrer">{p.name}</a> : p.name}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[p.deploys ? `${p.deploys} deploy${p.deploys === 1 ? "" : "s"}` : null, p.bandwidthBytes ? bytes(p.bandwidthBytes) : null].filter(Boolean).join(" · ")}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-medium">{credits(p.credits)}</TableCell>
                  <TableCell className="hidden sm:table-cell"><ShareBar v={p.share} /></TableCell>
                </TableRow>
              ))}
              {rest.credits >= 0.01 && (
                <TableRow className="text-muted-foreground hover:bg-transparent">
                  <TableCell className="max-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      Team-wide
                      <Tooltip>
                        <TooltipTrigger asChild><button className="text-xs underline decoration-dotted underline-offset-4">why?</button></TooltipTrigger>
                        <TooltipContent className="max-w-64">Netlify reports requests, compute and AI for the whole team, not per project, so Runway doesn't guess how to split them.</TooltipContent>
                      </Tooltip>
                    </div>
                    <div className="text-xs text-pretty whitespace-normal">{restParts || "not split by project"}</div>
                  </TableCell>
                  <TableCell className="text-right font-medium">{credits(rest.credits)}</TableCell>
                  <TableCell className="hidden sm:table-cell"><ShareBar v={used > 0 ? rest.credits / used : 0} muted /></TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function ShareBar({ v, muted }: { v: number; muted?: boolean }) {
  const pct = Math.round(v * 100);
  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${muted ? "bg-chart-4" : "bg-chart-1"}`} style={{ width: `${Math.min(100, Math.max(v > 0 ? 1.5 : 0, v * 100))}%` }} />
      </div>
      <span className="w-9 text-right text-xs text-muted-foreground">{pct < 1 && v > 0 ? "<1%" : `${pct}%`}</span>
    </div>
  );
}

/* ---------------- Overnight ---------------- */

const EVIDENCE: Record<string, (v: number) => string> = {
  requests: (v) => `${Math.round(v).toLocaleString("en-US")} requests`,
  trailing_median: (v) => `usual ${v >= 1000 ? Math.round(v).toLocaleString("en-US") : rate(v)}`,
  ratio: (v) => `${v}x usual`,
  bandwidth_bytes: (v) => bytes(v),
  trailing_median_bytes: (v) => `usual ${bytes(v)}`,
  credits: (v) => `${rate(v)} credits`,
  ai_credits: (v) => `${rate(v)} AI credits`,
  deploys_today: (v) => `${v} deploys`,
  max_in_60_min: (v) => `${v} in an hour`,
};

export function Overnight({ report }: { report: Report }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Overnight</CardTitle>
        <CardDescription>Yesterday, compared with the week before</CardDescription>
      </CardHeader>
      <CardContent>
        {report.anomalies.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing unusual. Yesterday looked like a normal day.</p>
        ) : (
          <ul className="divide-y">
            {report.anomalies.map((a) => (
              <li key={`${a.kind}-${a.projectId ?? "team"}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.severity === "high" ? "bg-destructive" : "bg-warning"}`} aria-label={a.severity === "high" ? "High" : "Notable"} />
                <div className="min-w-0 text-sm">
                  <p className="leading-relaxed">{a.text}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {Object.entries(a.evidence).filter(([k]) => EVIDENCE[k]).map(([k, v]) => EVIDENCE[k](Number(v))).join(" · ")}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------------- Daily credits ---------------- */

const dailyConfig = { total: { label: "Credits", color: "var(--chart-2)" } } satisfies ChartConfig;

export function Daily({ report }: { report: Report }) {
  const f = report.forecast;
  const pace = "burnPerDay" in f ? f.burnPerDay : null;
  const data = report.burn.map((d) => ({ day: d.date, total: d.total, live: d.live }));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily credits</CardTitle>
        <CardDescription>
          Last two weeks, with today so far striped. The dashed line is the pace the forecast uses ({pace !== null ? rate(pace) : "0"} a day); the plain 7-day average is {"meanPerDay" in f ? rate(f.meanPerDay) : "0"}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={dailyConfig} className="aspect-auto h-[180px] w-full">
          <BarChart data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={(d) => (data.find((x) => x.day === d)?.live ? "Today" : short(d))} />
            <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={axisNum} />
            <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent labelFormatter={(l, p) => `${short(String(l))}${p?.[0]?.payload?.live ? " (so far)" : ""}`} formatter={(v) => <span className="font-medium">{rate(Number(v))} credits</span>} />} />
            <defs>
              <pattern id="soFar" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill="var(--color-total)" fillOpacity={0.25} />
                <line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-total)" strokeWidth="3" />
              </pattern>
            </defs>
            <Bar dataKey="total" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.day} fill={d.live ? "url(#soFar)" : "var(--color-total)"} />)}
            </Bar>
            {pace !== null && <ReferenceLine y={pace} stroke="var(--chart-1)" strokeDasharray="4 4" />}
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

/* ---------------- Header actions + method ---------------- */

export function TeamActions({ report, onRefresh, onDisconnect }: { report: Report; onRefresh: () => Promise<void>; onDisconnect: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (report.team.sample) return <Badge variant="outline" className="border-warning/50 text-foreground">Sample data</Badge>;
  return (
    <div className="flex items-center gap-1">
      <span className="mr-2 hidden text-sm text-muted-foreground sm:inline">Updated {ago(report.lastSnapshotAt)}</span>
      <Button variant="ghost" size="sm" disabled={busy} onClick={async () => { setBusy(true); await onRefresh(); setBusy(false); }}>
        <RefreshCw className={busy ? "animate-spin" : ""} /> Refresh
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>Disconnect and delete data</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {report.team.name}?</AlertDialogTitle>
            <AlertDialogDescription>Runway deletes the stored token and every number it saved for this team. You can connect again later; history older than 90 days won't come back.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDisconnect}>Disconnect and delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function Method({ report }: { report: Report }) {
  const u = report.unitCosts;
  return (
    <section className="grid gap-8 text-sm text-muted-foreground md:grid-cols-2">
      <div className="space-y-2">
        <h2 className="font-medium text-foreground">How this is calculated</h2>
        <p>Every number comes from Netlify's own usage data, read once a day. The forecast and the overnight checks are plain arithmetic, the same every time.</p>
        <p>Project figures cover production deploys and bandwidth, which Netlify reports per site. Requests, compute and AI are reported for the whole team, so they show as team-wide.</p>
        <a className="inline-flex items-center gap-1 text-foreground hover:underline" href="https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/" target="_blank" rel="noreferrer">
          Netlify's credit billing FAQ <ExternalLink className="size-3.5" />
        </a>
      </div>
      <div className="space-y-2">
        <h2 className="font-medium text-foreground">Credit costs</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
          <dt className="text-foreground">Production deploy</dt><dd>{u.productionDeploy} credits (previews, branch and failed deploys are free)</dd>
          <dt className="text-foreground">Bandwidth</dt><dd>{u.perGiB} per GB</dd>
          <dt className="text-foreground">Requests</dt><dd>{u.per10kRequests} per 10,000</dd>
          <dt className="text-foreground">Compute</dt><dd>{u.perGBHour} per GB-hour</dd>
          <dt className="text-foreground">AI inference</dt><dd>{u.perAiDollar} per $1</dd>
        </dl>
      </div>
    </section>
  );
}
