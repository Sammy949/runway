import { useState } from "react";
import { RefreshCw, MoreHorizontal, ExternalLink } from "lucide-react";
import type { Report } from "../lib/report/build.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ago } from "./format.ts";

export const DAY = 86_400_000;
export const short = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/* ---------------- Balance series (used by the planner chart) ---------------- */

type Point = { t: number; actual?: number; projected?: number };

/** Balance over real time: history walked back from the live balance, then the forecast line to the pause (or reset). */
export function balanceSeries(r: Report) {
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

export const axisNum = (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v)));

/* ---------------- Team actions ---------------- */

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
        <p>Project credits cover production deploys and bandwidth, which Netlify bills per site. Requests, compute and AI are billed for the whole team, so they show as team-wide. Requests per project come from Runway's daily copies of Netlify's 24-hour request data, kept in Netlify Database.</p>
        <p>Runway writes the note's first sentence from the forecast. Claude writes the rest from one finding Runway picked, and proposes the plan. Runway checks every number Claude uses and works out what each step saves itself.</p>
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
