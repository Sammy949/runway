import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Report } from "../lib/report/build.ts";
import { BurnBars, Runway } from "./Runway.tsx";
import { ago, bytes, credits, fmtDate, rate } from "./format.ts";

function navigate(path: string) {
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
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
function onLink(e: React.MouseEvent<HTMLAnchorElement>) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  navigate(e.currentTarget.getAttribute("href")!);
}

export default function App() {
  const path = usePath();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  if (path === "/sample") return <ReportPage sample />;
  if (path === "/report") return <ReportPage sample={false} />;
  return <Landing />;
}

function Bar({ children }: { children?: React.ReactNode }) {
  return (
    <header className="wrap">
      <nav className="bar" aria-label="Main">
        <a className="wordmark" href="/" onClick={onLink} aria-label="Runway for Netlify, home">RUNWAY<small>for Netlify</small></a>
        {children}
      </nav>
    </header>
  );
}

/* ---------------- Landing ---------------- */

function Landing() {
  const [sample, setSample] = useState<Report | null>(null);
  const [sampleFailed, setSampleFailed] = useState(false);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    fetch("/api/report?sample=1").then((r) => (r.ok ? r.json() : Promise.reject())).then(setSample).catch(() => setSampleFailed(true));
    fetch("/api/me").then((r) => r.json()).then((m) => setConnected(Boolean(m.connected))).catch(() => {});
  }, []);

  return (
    <>
      <Bar />
      <main className="wrap land">
        <div className="land-head">
          <h1>Know before your sites go down.</h1>
          <p className="lede">
            When a Netlify team runs out of credits, <strong>every site on it pauses</strong>. Runway shows when that will happen, which project is spending the credits, and what changed overnight.
          </p>
          <div className="land-actions">
            <a className="btn" href="/sample" onClick={onLink}>View today's report <Go /></a>
            {connected ? <a className="btn alt" href="/report" onClick={onLink}>Open your team's report</a> : <Connect />}
          </div>
        </div>

        <figure className="land-runway" style={{ margin: 0 }}>
          {sample ? <Runway report={sample} /> : <div style={{ height: 190 }} aria-hidden="true" />}
          <figcaption>
            {sample
              ? `Sample team: ${credits(sample.balance.available)} of ${credits(sample.balance.total)} credits left, burning ${"burnPerDay" in sample.forecast ? rate(sample.forecast.burnPerDay) : "0"} a day.`
              : sampleFailed ? "The sample couldn't load." : "Loading the sample team."}
          </figcaption>
        </figure>

      </main>
    </>
  );
}

function Go() {
  return (
    <svg className="go" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 9 L9 3 M4.5 3 H9 V7.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Connect() {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teams, setTeams] = useState<{ id: string; name: string; plan: string | null }[] | null>(null);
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

  return (
    <form className="connect" onSubmit={submit}>
      <label htmlFor="token">Or connect your own team</label>
      <div className="field">
        <input id="token" type="password" autoComplete="off" spellCheck={false} placeholder="Netlify personal access token"
          value={token} onChange={(e) => setToken(e.target.value)} required aria-describedby="token-help" />
        <button className="btn alt" disabled={busy || token.trim().length === 0}>{busy ? "Checking…" : teams ? "Connect this team" : "Connect"}</button>
      </div>
      {teams && (
        <fieldset>
          <legend className="help">This token can see more than one team. Pick one:</legend>
          {teams.map((t) => (
            <label key={t.id}>
              <input type="radio" name="team" value={t.id} checked={accountId === t.id} onChange={() => setAccountId(t.id)} />
              {t.name}
            </label>
          ))}
        </fieldset>
      )}
      {error && <p className="err" role="alert">{error}</p>}
      <p className="help" id="token-help">
        Create one in Netlify under User settings, Applications. Runway only sends read requests. The token is stored encrypted and deleted when you disconnect.
      </p>
    </form>
  );
}

/* ---------------- Report ---------------- */

type Status = { connected: boolean; team?: { snapshot_status: string; snapshot_error: string | null } };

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

  // While the first snapshot runs, poll its status.
  useEffect(() => {
    if (state !== "pending") return;
    const t = setInterval(async () => {
      const m: Status = await fetch("/api/me").then((r) => r.json()).catch(() => ({ connected: true }));
      if (!m.connected) return setState("signedout");
      if (m.team?.snapshot_status === "ok") load();
      if (m.team?.snapshot_status === "error") {
        setMsg(m.team.snapshot_error);
        setState("error");
      }
    }, 3000);
    return () => clearInterval(t);
  }, [state, load]);

  if (state === "signedout") {
    return (
      <>
        <Bar />
        <main className="state">
          <h1>NOT CONNECTED</h1>
          <p>Connect a Netlify team to see its report, or look at the sample first.</p>
          <p><a className="btn" href="/" onClick={onLink}>Connect a team</a></p>
        </main>
      </>
    );
  }
  if (state !== "ready" || !report) {
    return (
      <>
        <Bar />
        <main className="state" aria-live="polite">
          {state === "error" ? (
            <>
              <h1>NO REPORT</h1>
              <p className="err">{msg ?? "The report couldn't load."}</p>
              <p><button className="btn" onClick={() => { setMsg(null); setState("loading"); load(); }}>Try again</button></p>
            </>
          ) : state === "pending" ? (
            <>
              <h1>TAXIING</h1>
              <p>Reading the last 90 days of usage from Netlify. This takes about a minute the first time.</p>
            </>
          ) : (
            <p>Loading the report.</p>
          )}
        </main>
      </>
    );
  }
  return <ReportView report={report} onRefreshed={load} />;
}

function ReportView({ report, onRefreshed }: { report: Report; onRefreshed: () => void }) {
  const f = report.forecast;
  const sample = report.team.sample;
  const pace = "burnPerDay" in f ? f.burnPerDay : 0;

  return (
    <>
      <Bar>
        <p className="team">
          <strong>{report.team.name}</strong>
          {sample ? <> · <span className="sample-flag">sample data</span></> : <> · updated {ago(report.lastSnapshotAt)}</>}
        </p>
      </Bar>
      <main className="wrap">
        <section className="fold" aria-labelledby="verdict">
          <div className="verdict">
            <div className="days" aria-hidden="true">
              {f.kind === "runs_out" ? (
                <>{f.daysLeft < 10 ? f.daysLeft.toFixed(1) : Math.round(f.daysLeft)}<span className="unit">DAYS</span></>
              ) : f.kind === "no_data" ? "SOON" : "CLEAR"}
            </div>
            <div>
              <h1 id="verdict">{report.headline}</h1>
              <p className="when">
                {f.kind === "runs_out" ? (
                  <>At <strong>{rate(pace)} credits a day</strong>, sites pause around <strong>{fmtDate(f.pauseAt, true)}</strong>. <strong>{credits(report.balance.available)}</strong> of {credits(report.balance.total)} credits left.</>
                ) : (
                  <><strong>{credits(report.balance.available)}</strong> of {credits(report.balance.total)} credits left{f.kind !== "no_data" && <>, using about <strong>{rate(pace)} a day</strong></>}. Credits reset <strong>{fmtDate(report.period.end)}</strong>.</>
                )}
              </p>
            </div>
          </div>
          <Runway report={report} />
        </section>

        <div className="grid2">
          <Projects report={report} />
          <Overnight report={report} />
        </div>

        <section className="burn panel" aria-labelledby="burn-h">
          <h2 id="burn-h" style={{ margin: "0 0 4px", fontSize: 19 }}>Daily credits</h2>
          <p className="sub" style={{ margin: "0 0 18px", color: "var(--paint-dim)", fontSize: 14 }}>
            The forecast weights recent days more. The plain 7-day average is {"meanPerDay" in f ? rate(f.meanPerDay) : "0"} a day.
          </p>
          <BurnBars report={report} />
        </section>

        <Foot report={report} onRefreshed={onRefreshed} />
      </main>
    </>
  );
}

function Projects({ report }: { report: Report }) {
  const total = report.balance.used;
  const rest = report.unattributed;
  const restParts = [
    ...Object.entries(rest.byMeter).map(([k, v]) => `${k} ${credits(v ?? 0)}`),
    ...(rest.notItemised >= 0.01 ? [`today so far ${credits(rest.notItemised)}, not itemised yet`] : []),
  ].join(", ");
  return (
    <section className="panel" aria-labelledby="proj-h">
      <h2 id="proj-h">Where the credits went</h2>
      <p className="sub">{credits(total)} credits used since {fmtDate(report.period.start)}</p>
      {report.projects.length === 0 && rest.credits < 0.01 ? (
        <p className="quiet">No credits used this period yet.</p>
      ) : (
        <div className="ptable" role="table" aria-label="Credits by project">
          <div className="row head" role="row">
            <span role="columnheader">Project</span><span role="columnheader" className="num">Credits</span><span role="columnheader" className="share-col">Share</span>
          </div>
          {report.projects.slice(0, 8).map((p) => (
            <div className="row" role="row" key={p.id}>
              <span className="name" role="cell">
                {p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.name}</a> : <span>{p.name}</span>}
                <small>{[p.deploys ? `${p.deploys} deploy${p.deploys === 1 ? "" : "s"}` : null, p.bandwidthBytes ? bytes(p.bandwidthBytes) : null].filter(Boolean).join(", ")}</small>
              </span>
              <span className="num" role="cell">{credits(p.credits)}</span>
              <span role="cell" className="share-col"><Share v={p.share} /></span>
            </div>
          ))}
          {rest.credits >= 0.01 && (
            <div className="row rest" role="row">
              <span className="name" role="cell"><span>Team-wide</span><small>{restParts || "not split by project"}</small></span>
              <span className="num" role="cell">{credits(rest.credits)}</span>
              <span role="cell" className="share-col"><Share v={total > 0 ? rest.credits / total : 0} /></span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Share({ v }: { v: number }) {
  const pct = Math.round(v * 100);
  return (
    <span className="share">
      <span className="track"><span className="fill" style={{ width: `${Math.min(100, Math.max(v > 0 ? 2 : 0, v * 100))}%`, display: "block" }} /></span>
      <span>{pct < 1 && v > 0 ? "<1%" : `${pct}%`}</span>
    </span>
  );
}

const EVIDENCE_LABEL: Record<string, (v: number) => string> = {
  requests: (v) => `${Math.round(v).toLocaleString("en-US")} requests`,
  trailing_median: (v) => `usual ${v >= 1000 ? Math.round(v).toLocaleString("en-US") : v}`,
  ratio: (v) => `${v}x`,
  bandwidth_bytes: (v) => bytes(v),
  trailing_median_bytes: (v) => `usual ${bytes(v)}`,
  credits: (v) => `${v} credits`,
  ai_credits: (v) => `${v} AI credits`,
  deploys_today: (v) => `${v} deploys`,
  max_in_60_min: (v) => `${v} within an hour`,
  credits_today: (v) => `${v} credits`,
};

function Overnight({ report }: { report: Report }) {
  return (
    <section className="panel" aria-labelledby="night-h">
      <h2 id="night-h">Overnight</h2>
      <p className="sub">Unusual activity yesterday, judged against the week before</p>
      {report.anomalies.length === 0 ? (
        <p className="quiet">Nothing unusual. Usage looked like a normal day.</p>
      ) : (
        <ul className="events">
          {report.anomalies.map((a) => (
            <li key={`${a.kind}-${a.projectId ?? "team"}`} className={a.severity}>
              <p className="what">{a.text}</p>
              <p className="evidence">
                {Object.entries(a.evidence).filter(([k]) => EVIDENCE_LABEL[k]).map(([k, v]) => EVIDENCE_LABEL[k](Number(v))).join(", ")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Foot({ report, onRefreshed }: { report: Report; onRefreshed: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const u = report.unitCosts;

  async function refresh() {
    setNote("Asking Netlify for fresh numbers…");
    const r = await fetch("/api/refresh", { method: "POST" }).catch(() => null);
    const body = r ? await r.json().catch(() => ({})) : {};
    if (!r) return setNote("Couldn't reach Runway.");
    if (!r.ok) return setNote(body.error ?? "Refresh failed.");
    const poll = setInterval(async () => {
      const m: Status = await fetch("/api/me").then((x) => x.json()).catch(() => ({ connected: true }));
      if (m.team?.snapshot_status === "ok") { clearInterval(poll); setNote("Updated."); onRefreshed(); }
      if (m.team?.snapshot_status === "error") { clearInterval(poll); setNote(m.team.snapshot_error ?? "Refresh failed."); }
    }, 3000);
  }
  async function disconnect() {
    const r = await fetch("/api/disconnect", { method: "POST" }).catch(() => null);
    if (r?.ok) navigate("/");
    else setNote("Couldn't disconnect. Try again.");
  }

  return (
    <footer className="foot">
      <div>
        <h3>How this is calculated</h3>
        <p>Every number comes from Netlify's own usage data, read once a day. The forecast and the overnight checks are plain arithmetic, the same every time.</p>
        <p>Project figures cover production deploys and bandwidth, which Netlify reports per site. Requests, compute and AI are only reported for the whole team, so they appear as team-wide.</p>
        {report.team.sample ? (
          <p><strong style={{ color: "var(--paint)" }}>This is sample data for a made-up team.</strong>{" "}
            <a href="/" onClick={onLink}>Connect your own team</a> to see real numbers.</p>
        ) : (
          <div className="settings">
            <button className="link-btn" onClick={refresh}>Refresh now</button>
            {confirming ? (
              <span className="confirm" role="group" aria-label="Confirm disconnect">
                Delete everything Runway stored for this team?
                <button className="link-btn danger" onClick={disconnect}>Delete and disconnect</button>
                <button className="link-btn" onClick={() => setConfirming(false)}>Keep it</button>
              </span>
            ) : (
              <button className="link-btn danger" onClick={() => setConfirming(true)}>Disconnect and delete my data</button>
            )}
            {note && <span role="status">{note}</span>}
          </div>
        )}
      </div>
      <div>
        <h3>Credit costs</h3>
        <dl className="costs">
          <dt>Production deploy</dt><dd>{u.productionDeploy} credits. Previews, branch deploys and failed deploys cost nothing.</dd>
          <dt>Bandwidth</dt><dd>{u.perGiB} per GB</dd>
          <dt>Requests</dt><dd>{u.per10kRequests} per 10,000</dd>
          <dt>Compute</dt><dd>{u.perGBHour} per GB-hour</dd>
          <dt>AI inference</dt><dd>{u.perAiDollar} per $1</dd>
        </dl>
      </div>
    </footer>
  );
}
