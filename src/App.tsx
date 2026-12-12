import { useCallback, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Report } from "../lib/report/build.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import netlifyLogo from "./assets/netlify/full.svg";
import { Planner, ReportHeader, ReportView } from "./report-view.tsx";
import { ConnectPage } from "./connect.tsx";
import { Method, TeamActions } from "./report.tsx";
import { AlertsProvider } from "./alerts.tsx";
import { DisconnectedPage, type DisconnectedState } from "./disconnected.tsx";

export function navigate(path: string, state: unknown = null) {
  history.pushState(state, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
export function onLink(e: MouseEvent<HTMLAnchorElement>) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  navigate(e.currentTarget.getAttribute("href")!);
}
function usePath() {
  const [p, setP] = useState(location.pathname);
  useEffect(() => {
    const on = () => setP(location.pathname);
    addEventListener("popstate", on);
    return () => removeEventListener("popstate", on);
  }, []);
  return p;
}

export default function App() {
  const path = usePath();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  return (
    <TooltipProvider delayDuration={150}>
      {path === "/connect" ? <ConnectPage /> : path === "/sample" ? <ReportPage sample /> : path === "/report" ? <ReportPage sample={false} /> : path === "/disconnected" ? <DisconnectedPage /> : <Landing />}
      <Toaster position="bottom-center" />
    </TooltipProvider>
  );
}

export function Shell({ right, children }: { right?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <a href="/" onClick={onLink} className="flex items-center gap-2 font-semibold tracking-tight" aria-label="Runway for Netlify, home">
            <Mark />
            Runway
            <Badge variant="outline" className="gap-1.5 py-0.5 font-normal text-muted-foreground">
              for <img src={netlifyLogo} alt="Netlify" className="h-3 w-auto" />
            </Badge>
          </a>
          <div className="ml-auto">{right}</div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">{children}</main>
    </div>
  );
}

/** Runway mark: a runway seen from the approach, with a centreline. */
function Mark() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d="M8 2.5h6l4.5 17h-15z" fill="var(--primary)" />
      <path d="M11 5v2.6M11 10v2.6M11 15v2.6" stroke="var(--primary-foreground)" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/* ---------------- Landing ---------------- */

export function useConnected() {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then((m) => setConnected(Boolean(m.connected))).catch(() => {});
  }, []);
  return connected;
}

export function Footer() {
  return (
    <footer className="mt-24 flex flex-wrap items-center justify-between gap-3 border-t pt-6 text-sm text-muted-foreground">
      <p>An independent tool. Not made by or affiliated with Netlify.</p>
      <nav className="flex gap-5">
        <a href="/sample" onClick={onLink} className="hover:text-foreground">Sample report</a>
        <a href="/connect" onClick={onLink} className="hover:text-foreground">How connecting works</a>
      </nav>
    </footer>
  );
}

const HOW = [
  { title: "Kept in Netlify Database", body: "Every morning Runway saves your team's usage. Netlify keeps per-project requests for 24 hours. Runway keeps them, so a spike has something to compare against." },
  { title: "Written by Claude", body: "Runway works out the facts and writes the first sentence. Claude writes the rest of the morning note from one finding, through Netlify AI Gateway." },
  { title: "Checked before you see it", body: "Every number in the note has to match Runway's facts. If one doesn't, Runway shows its own sentence instead." },
];

function Landing() {
  const [sample, setSample] = useState<Report | null>(null);
  const connected = useConnected();
  useEffect(() => {
    fetch("/api/report?sample=1").then((r) => (r.ok ? r.json() : null)).then(setSample).catch(() => {});
  }, []);
  const primary = connected
    ? <Button asChild size="lg" className="max-sm:h-11"><a href="/report" onClick={onLink}>Open your report</a></Button>
    : <Button asChild size="lg" className="max-sm:h-11"><a href="/connect" onClick={onLink}>Connect your team</a></Button>;

  return (
    <Shell right={
      <Button asChild variant="outline" className="h-9 bg-card px-3.5 shadow-none max-sm:h-11">
        {connected
          ? <a href="/report" onClick={onLink}><span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />Open report</a>
          : <a href="/connect" onClick={onLink}>Connect a team</a>}
      </Button>
    }>
      <section className="max-w-3xl pt-14 pb-10 sm:pt-20">
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Know before your sites go down.</h1>
        <p className="mt-4 max-w-2xl text-lg text-pretty text-muted-foreground">
          When a Netlify team runs out of credits, every site on it pauses. Runway forecasts the day it happens, shows which project is spending, and flags what changed overnight.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          {primary}
          <a href="/sample" onClick={onLink} className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline sm:min-h-0">Open the full sample report</a>
        </div>
      </section>

      <section aria-label="Sample report">
        <p className="mb-3 text-sm text-muted-foreground">This morning's report for a sample team:</p>
        <div className="relative overflow-hidden rounded-2xl border bg-background">
          <div className="max-h-[1020px] overflow-hidden p-5 sm:max-h-[900px] sm:p-8" inert>
            {sample ? <><ReportHeader report={sample} preview /><div className="mt-12"><Planner report={sample} interactive={false} /></div></> : <Skeleton className="h-[640px] w-full rounded-xl" />}
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-b from-transparent to-background" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-6 flex justify-center">
            <Button asChild size="lg" className="max-sm:h-11"><a href="/sample" onClick={onLink}>See the whole report</a></Button>
          </div>
        </div>
      </section>

      <section className="mt-24" aria-labelledby="how">
        <h2 id="how" className="text-xl font-semibold tracking-tight">How it works</h2>
        <ol className="mt-6 grid gap-8 md:grid-cols-3">
          {HOW.map((h, i) => (
            <li key={h.title}>
              <p className="text-sm font-medium text-muted-foreground tabular-nums">{i + 1}</p>
              <h3 className="mt-1 font-semibold">{h.title}</h3>
              <p className="mt-1.5 text-pretty text-muted-foreground">{h.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {!connected && (
        <section className="mt-24 grid gap-6 rounded-xl border bg-card p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight">See your own team's runway</h2>
            <p className="max-w-2xl text-pretty text-muted-foreground">
              The next page explains exactly what Runway reads, how access is stored, and how to remove it.
            </p>
          </div>
          <Button asChild size="lg" className="max-sm:h-11"><a href="/connect" onClick={onLink}>Connect your team</a></Button>
        </section>
      )}
      <Footer />
    </Shell>
  );
}

export function Connect({ bare = false }: { bare?: boolean } = {}) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teams, setTeams] = useState<{ id: string; name: string }[] | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, accountId }) });
      const body = await r.json().catch(() => ({}));
      if (r.status === 300) {
        setTeams(body.chooseTeam);
        setAccountId(body.chooseTeam[0]?.id ?? null);
      } else if (r.ok) {
        setToken("");
        navigate("/report");
      } else setError(body.error ?? "Something went wrong. Try again.");
    } catch {
      setError("Couldn't reach Runway. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const form = (
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="token">Netlify personal access token</Label>
            <Input id="token" className="max-sm:h-11" type="password" autoComplete="off" spellCheck={false} placeholder="nfp_…" value={token}
              onChange={(e) => setToken(e.target.value)} aria-invalid={Boolean(error)} aria-describedby="token-help" />
            <p id="token-help" className="text-xs text-muted-foreground">Starts with <span className="font-mono">nfp_</span>. Checked with Netlify before anything is saved.</p>
          </div>
          {teams && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">This token sees more than one team</legend>
              {teams.map((t) => (
                <label key={t.id} className="flex min-h-9 items-center gap-3 rounded-md border px-3 text-sm has-[:checked]:border-primary">
                  <input type="radio" name="team" className="accent-[var(--primary)]" checked={accountId === t.id} onChange={() => setAccountId(t.id)} />
                  {t.name}
                </label>
              ))}
            </fieldset>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy || token.trim().length === 0} className="w-full max-sm:h-11 sm:w-auto sm:justify-self-start">
            {busy && <Loader2 className="animate-spin" />} {busy ? "Checking token" : teams ? "Connect this team" : "Connect"}
          </Button>
        </form>
  );
  return bare ? form : <Card><CardContent>{form}</CardContent></Card>;
}

/* ---------------- Report ---------------- */

type Me = { connected: boolean; read?: "ready" | "reading" | "failed"; team?: { snapshot_status: string; snapshot_error: string | null } };
const me = (): Promise<Me> => fetch("/api/me").then((r) => r.json()).catch(() => ({ connected: true }));

function waitFor(done: (m: Me) => boolean): Promise<Me> {
  return new Promise((resolve) => {
    const t = setInterval(async () => {
      const m = await me();
      if (!m.connected || done(m)) {
        clearInterval(t);
        resolve(m);
      }
    }, 3000);
  });
}
const snapshotDone = (m: Me) => m.team?.snapshot_status === "ok" || m.team?.snapshot_status === "error";

function ReportPage({ sample }: { sample: boolean }) {
  const [report, setReport] = useState<Report | null>(null);
  const [state, setState] = useState<"loading" | "pending" | "failed" | "error" | "ready" | "signedout">("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(sample ? "/api/report?sample=1" : "/api/report");
      if (r.status === 401) return setState("signedout");
      if (r.status === 202) return setState((await r.json().catch(() => ({}))).failed ? "failed" : "pending");
      if (!r.ok) throw new Error();
      setReport(await r.json());
      setState("ready");
    } catch {
      setState("error");
    }
  }, [sample]);

  useEffect(() => {
    setState("loading");
    load();
  }, [load]);

  useEffect(() => {
    if (state !== "pending") return;
    let live = true;
    // Wait for the first full read, not the first saved number: the balance lands before the projects do.
    waitFor((m) => m.read === "ready" || m.read === "failed").then((m) => {
      if (!live) return;
      if (!m.connected) setState("signedout");
      else if (m.read === "failed") setState("failed");
      else load();
    });
    return () => {
      live = false;
    };
  }, [state, load]);

  async function refresh() {
    const r = await fetch("/api/refresh", { method: "POST" }).catch(() => null);
    const body = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) {
      toast(body.error ?? "Refresh failed.");
      return;
    }
    if (body.status === "recent") {
      toast(body.message ?? "Refreshed a few minutes ago.");
      return;
    }
    const m = await waitFor(snapshotDone);
    if (m.team?.snapshot_status === "ok") {
      await load();
      toast("Updated with fresh numbers from Netlify.");
    } else toast(m.team?.snapshot_error ?? "Refresh failed.");
  }
  async function retry() {
    // Queue first, then wait: polling before the retry lands would still see the failed read.
    setRetrying(true);
    const r = await fetch("/api/refresh", { method: "POST" }).catch(() => null);
    setRetrying(false);
    if (r?.ok) setState("pending");
    else toast("Couldn't reach Runway. Try again in a minute.");
  }
  async function disconnect() {
    const r = await fetch("/api/disconnect", { method: "POST" }).catch(() => null);
    if (r?.ok) {
      const state: DisconnectedState = report ? { team: report.team.name, requestDays: report.requests.days } : null;
      navigate("/disconnected", state);
    } else toast("Couldn't disconnect. Try again.");
  }

  if (state !== "ready" || !report) {
    return (
      <Shell>
        <div className="grid min-h-[60vh] place-items-center" aria-live="polite">
          {state === "loading" ? (
            <div className="w-full space-y-4 pt-8">
              <Skeleton className="h-[420px] rounded-xl" />
              <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-64 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>
            </div>
          ) : (
            <Card className="w-full max-w-md text-center">
              <CardHeader>
                <CardTitle>{state === "pending" ? "Reading your usage" : state === "signedout" ? "No team connected" : state === "failed" ? "Couldn't finish reading your usage" : "The report didn't load"}</CardTitle>
                <CardDescription>
                  {state === "pending" ? "Runway is pulling the last 90 days from Netlify. This takes under a minute the first time."
                    : state === "signedout" ? "Connect a Netlify team to see its report, or look at the sample first."
                    : state === "failed" ? "Runway stopped partway through reading your team from Netlify. Nothing was lost. Retrying usually works."
                    : msg ?? "Something went wrong reading the report."}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-center gap-2">
                {state === "pending" && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
                {state === "signedout" && (
                  <>
                    <Button asChild><a href="/connect" onClick={onLink}>Connect a team</a></Button>
                    <Button asChild variant="ghost"><a href="/sample" onClick={onLink}>See the sample</a></Button>
                  </>
                )}
                {state === "failed" && <Button onClick={retry} disabled={retrying}>{retrying && <Loader2 className="animate-spin" />}Retry</Button>}
                {state === "error" && <Button onClick={() => { setMsg(null); setState("loading"); load(); }}>Try again</Button>}
              </CardContent>
            </Card>
          )}
        </div>
      </Shell>
    );
  }

  return (
    <Shell right={<TeamActions report={report} onRefresh={refresh} onDisconnect={disconnect} />}>
      {report.team.sample ? <ReportView report={report} /> : <AlertsProvider teamName={report.team.name}><ReportView report={report} /></AlertsProvider>}
      <div className="mt-12 border-t pt-8"><Method report={report} /></div>
    </Shell>
  );
}
