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
import { ConnectPage } from "./connect.tsx";
import { Daily, Method, Overnight, Projects, TeamActions, Verdict } from "./report.tsx";

export function navigate(path: string) {
  history.pushState(null, "", path);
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
      {path === "/connect" ? <ConnectPage /> : path === "/sample" ? <ReportPage sample /> : path === "/report" ? <ReportPage sample={false} /> : <Landing />}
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
    <Shell right={connected ? <Button asChild size="sm" variant="ghost"><a href="/report" onClick={onLink}>Your report</a></Button> : <Button asChild size="sm" variant="ghost"><a href="/connect" onClick={onLink}>Connect</a></Button>}>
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

      <section aria-label="Sample report" className="space-y-4">
        <p className="text-sm text-muted-foreground">This morning's report for a sample team, Acme Studio:</p>
        {sample ? <Verdict report={sample} /> : <Skeleton className="h-[470px] w-full rounded-xl sm:h-[420px]" />}
        <div>
          <div className="relative max-h-[340px] overflow-hidden">
            <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr] lg:items-start">
              {sample ? <><Projects report={sample} /><Overnight report={sample} /></> : <><Skeleton className="h-72 rounded-xl" /><Skeleton className="h-72 rounded-xl" /></>}
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-transparent to-background" aria-hidden="true" />
          </div>
          <div className="mt-2 flex justify-center">
            <Button asChild variant="outline" className="max-sm:h-11"><a href="/sample" onClick={onLink}>See the whole report</a></Button>
          </div>
        </div>
      </section>

      {!connected && (
        <section className="mt-24 grid gap-6 rounded-xl border bg-card p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight">See your own team's runway</h2>
            <p className="max-w-2xl text-pretty text-muted-foreground">
              Connecting takes about two minutes. The next page explains exactly what Runway reads, how the token is stored, and how to remove it.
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

type Me = { connected: boolean; team?: { snapshot_status: string; snapshot_error: string | null } };
const me = (): Promise<Me> => fetch("/api/me").then((r) => r.json()).catch(() => ({ connected: true }));

function waitForSnapshot(): Promise<Me> {
  return new Promise((resolve) => {
    const t = setInterval(async () => {
      const m = await me();
      if (!m.connected || m.team?.snapshot_status === "ok" || m.team?.snapshot_status === "error") {
        clearInterval(t);
        resolve(m);
      }
    }, 3000);
  });
}

function ReportPage({ sample }: { sample: boolean }) {
  const [report, setReport] = useState<Report | null>(null);
  const [state, setState] = useState<"loading" | "pending" | "error" | "ready" | "signedout">("loading");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(sample ? "/api/report?sample=1" : "/api/report");
      if (r.status === 401) return setState("signedout");
      if (r.status === 202) return setState("pending");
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
    waitForSnapshot().then((m) => {
      if (!live) return;
      if (!m.connected) setState("signedout");
      else if (m.team?.snapshot_status === "error") {
        setMsg(m.team.snapshot_error);
        setState("error");
      } else load();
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
    const m = await waitForSnapshot();
    if (m.team?.snapshot_status === "ok") {
      await load();
      toast("Updated with fresh numbers from Netlify.");
    } else toast(m.team?.snapshot_error ?? "Refresh failed.");
  }
  async function disconnect() {
    const r = await fetch("/api/disconnect", { method: "POST" }).catch(() => null);
    if (r?.ok) {
      toast("Disconnected. Runway deleted this team's data.");
      navigate("/");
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
                <CardTitle>{state === "pending" ? "Reading your usage" : state === "signedout" ? "No team connected" : "The report didn't load"}</CardTitle>
                <CardDescription>
                  {state === "pending" ? "Runway is pulling the last 90 days from Netlify. This takes under a minute the first time."
                    : state === "signedout" ? "Connect a Netlify team to see its report, or look at the sample first."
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
      <div className="flex flex-wrap items-baseline justify-between gap-2 pt-8 pb-4">
        <h2 className="text-sm font-medium">
          {report.team.name}
          {report.team.plan && <span className="ml-2 font-normal text-muted-foreground">{report.team.plan} plan</span>}
        </h2>
        {report.team.sample && <a href="/connect" onClick={onLink} className="text-sm font-medium text-primary hover:underline">Connect your own team</a>}
      </div>
      <div className="space-y-4">
        <Verdict report={report} />
        <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr] lg:items-start">
          <Projects report={report} />
          <Overnight report={report} />
        </div>
        <Daily report={report} />
      </div>
      <div className="mt-12 border-t pt-8"><Method report={report} /></div>
    </Shell>
  );
}
