// Connect page: a three-step wizard. Nothing is saved until the token is submitted in step 3.
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Check, ExternalLink, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Stepper, StepperContent, StepperIndicator, StepperItem, StepperNav, StepperPanel,
  StepperSeparator, StepperTitle, StepperTrigger,
} from "@/components/reui/stepper";
import { Skeleton } from "@/components/ui/skeleton";
import { Connect, Footer, Shell, navigate, onLink } from "./App.tsx";
import netlifyMark from "./assets/netlify/monogram-white.svg";

const TOKEN_URL = "https://app.netlify.com/user/applications#personal-access-tokens";

const STEPS = [
  { title: "Before you start", short: "What it reads" },
  { title: "Create a token", short: "In Netlify" },
  { title: "Paste and connect", short: "Here" },
];

/* ---------------- shared content ---------------- */

function Reads() {
  return (
    <div className="grid gap-6 text-sm sm:grid-cols-2">
      <div>
        <p className="font-medium">Runway reads</p>
        <ul className="mt-2 space-y-1.5">
          {["Your team's name and plan", "Credit balance and usage by meter", "Site names", "Production deploy counts and times", "Bandwidth and requests per site"].map((x) => (
            <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{x}</li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-medium">It never</p>
        <ul className="mt-2 space-y-1.5 text-muted-foreground">
          {["Deploys, edits or deletes anything", "Reads environment variables or secrets", "Reads site code or form submissions"].map((x) => (
            <li key={x} className="flex gap-2"><X className="mt-0.5 size-4 shrink-0" />{x}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Kept({ compact }: { compact?: boolean }) {
  const items: [string, string][] = [
    ["Encrypted.", "Stored with AES-256-GCM. The key is kept apart from the database."],
    ["Never shown again.", "Not displayed, logged, or sent anywhere except Netlify's API."],
    ["Yours to remove.", "Disconnecting deletes the token and every number saved. You can also revoke it in Netlify."],
  ];
  return (
    <div className={compact ? "space-y-2 text-sm text-muted-foreground" : "space-y-3 text-sm text-muted-foreground"}>
      {items.map(([a, b]) => <p key={a}><span className="font-medium text-foreground">{a}</span> {b}</p>)}
    </div>
  );
}

const Honest = () => (
  <p className="rounded-lg bg-muted/60 p-3 text-sm text-pretty text-muted-foreground">
    A Netlify token can't be limited to read-only, so it can do anything your account can. Create one just for Runway, with an expiry date, so you can revoke it without affecting anything else.
  </p>
);

function CreateToken() {
  return (
    <div className="space-y-4 text-sm">
      <ol className="list-decimal space-y-2 pl-5 text-muted-foreground marker:text-foreground">
        <li>Open Netlify's token page. It opens in a new tab.</li>
        <li>Choose <span className="font-medium text-foreground">New access token</span>.</li>
        <li>Name it <span className="font-medium text-foreground">Runway</span>, so you can find it later.</li>
        <li>Pick an expiry date. When it expires Runway stops updating, and you can connect again with a new one.</li>
        <li>Copy the token. Netlify only shows it once.</li>
      </ol>
      <Button asChild variant="outline" className="max-sm:h-11">
        <a href={TOKEN_URL} target="_blank" rel="noreferrer">Open Netlify's token page <ExternalLink /></a>
      </Button>
    </div>
  );
}

function StepButtons({ step, setStep, last }: { step: number; setStep: (n: number) => void; last?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      {step > 1 ? <Button variant="ghost" className="max-sm:h-11" onClick={() => setStep(step - 1)}><ArrowLeft /> Back</Button> : <a href="/sample" onClick={onLink} className="text-sm text-muted-foreground hover:text-foreground">Look at the sample first</a>}
      {!last && <Button className="max-sm:h-11" onClick={() => setStep(step + 1)}>{step === 1 ? "Continue" : "I have a token"}</Button>}
    </div>
  );
}

const completed = { completed: <Check className="size-3.5" /> };

/* ---------------- page ---------------- */

const ERRORS: Record<string, string> = {
  denied: "You declined on Netlify, so nothing was saved.",
  state: "That sign-in expired or didn't match. Start again.",
  exchange: "Netlify didn't finish the sign-in. Try again.",
  oauth_off: "Netlify sign-in isn't set up here yet. Use a personal access token instead.",
  rejected: "Netlify didn't accept the sign-in. Try again.",
  unreachable: "Couldn't reach Netlify. Try again in a minute.",
  no_teams: "That Netlify account can't see any teams.",
  no_credits: "Runway couldn't read credit usage for that team. It needs a team on a credit-based plan.",
};

function useMe() {
  const [me, setMe] = useState<{ connected: boolean; oauth: boolean } | null>(null);
  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then((m) => setMe({ connected: Boolean(m.connected), oauth: Boolean(m.oauth) })).catch(() => setMe({ connected: false, oauth: false }));
  }, []);
  return me;
}

function ContinueWithNetlify() {
  const [going, setGoing] = useState(false);
  return (
    <Button asChild size="lg" className="h-11 w-full bg-[#131619] text-white hover:bg-[#131619]/90 sm:w-auto">
      <a href="/api/auth/start" onClick={() => setGoing(true)} aria-busy={going}>
        {going ? <Loader2 className="animate-spin" /> : <img src={netlifyMark} alt="" className="size-4" />}
        Continue with Netlify
      </a>
    </Button>
  );
}

const HonestOAuth = () => (
  <p className="rounded-lg bg-muted/60 p-3 text-sm text-pretty text-muted-foreground">
    Netlify doesn't offer read-only access, so approving gives Runway the same access as your account. Runway only reads usage, and disconnecting deletes the access token.
  </p>
);

export function ConnectPage() {
  const params = new URLSearchParams(location.search);
  const error = params.get("error");
  const me = useMe();
  if (params.get("choose") === "1") return <ChooseTeam />;
  return <Wizard me={me} error={error} />;
}

function Wizard({ me, error }: { me: { connected: boolean; oauth: boolean } | null; error: string | null }) {
  const [step, setStep] = useState(error ? 2 : 1);
  const [mode, setMode] = useState<"netlify" | "token" | null>(null);
  const oauth = me?.oauth ?? false;
  const useToken = mode === "token" || (me !== null && !oauth);
  const steps = useToken ? STEPS : [STEPS[0], { title: "Approve on Netlify", short: "On netlify.com" }];
  const last = steps.length;

  return (
    <Shell>
      <div className="mx-auto max-w-2xl pt-10 sm:pt-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Connect a Netlify team</h1>
        <p className="mt-2 text-muted-foreground">{useToken ? "Three short steps." : "Two short steps."} Nothing is saved until the last one.</p>
        {me?.connected && (
          <p className="mt-4 rounded-lg border bg-card p-3 text-sm">A team is already connected. <a href="/report" onClick={onLink} className="font-medium text-primary hover:underline">Open its report</a></p>
        )}
        <Stepper value={Math.min(step, last)} onValueChange={setStep} indicators={completed} className="mt-8">
          <StepperNav className="mb-6">
            {steps.map((s, i) => (
              <StepperItem key={s.title} step={i + 1}>
                <StepperTrigger className="gap-2">
                  <StepperIndicator className="size-7 text-sm">{i + 1}</StepperIndicator>
                  <StepperTitle className="hidden sm:block group-data-[state=inactive]/step:text-muted-foreground">{s.title}</StepperTitle>
                </StepperTrigger>
                {i < steps.length - 1 && <StepperSeparator className="mx-3 group-data-[state=completed]/step:bg-primary" />}
              </StepperItem>
            ))}
          </StepperNav>
          <StepperPanel>
            <Card>
              <StepperContent value={1} className="flex flex-col gap-4">
                <CardHeader><CardTitle>What Runway does with access</CardTitle><CardDescription>It reads usage numbers, once a day.</CardDescription></CardHeader>
                <CardContent className="space-y-5"><Reads /><Kept compact /></CardContent>
              </StepperContent>
              {useToken ? (
                <>
                  <StepperContent value={2} className="flex flex-col gap-4">
                    <CardHeader><CardTitle>Create a token for Runway</CardTitle><CardDescription>In your Netlify user settings.</CardDescription></CardHeader>
                    <CardContent className="space-y-5"><Honest /><CreateToken /></CardContent>
                  </StepperContent>
                  <StepperContent value={3} className="flex flex-col gap-4">
                    <CardHeader><CardTitle>Paste it and connect</CardTitle><CardDescription>Runway checks the token with Netlify, then reads the last 90 days. That takes under a minute.</CardDescription></CardHeader>
                    <CardContent className="space-y-4">
                      <Connect bare />
                      {oauth && <button type="button" onClick={() => { setMode("netlify"); setStep(2); }} className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">Use Netlify sign-in instead</button>}
                    </CardContent>
                  </StepperContent>
                </>
              ) : (
                <StepperContent value={2} className="flex flex-col gap-4">
                  <CardHeader><CardTitle>Approve Runway on Netlify</CardTitle><CardDescription>You'll go to netlify.com to approve, then come straight back. Runway then reads the last 90 days, which takes under a minute.</CardDescription></CardHeader>
                  <CardContent className="space-y-5">
                    {error && <p role="alert" className="text-sm text-destructive">{ERRORS[error] ?? "Something went wrong. Try again."}</p>}
                    <ContinueWithNetlify />
                    <HonestOAuth />
                    <button type="button" onClick={() => { setMode("token"); setStep(2); }} className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">Use a personal access token instead</button>
                  </CardContent>
                </StepperContent>
              )}
              <CardFooter className="border-t"><div className="w-full"><StepButtons step={Math.min(step, last)} setStep={setStep} last={Math.min(step, last) === last} /></div></CardFooter>
            </Card>
          </StepperPanel>
        </Stepper>
      </div>
      <Footer />
    </Shell>
  );
}

function ChooseTeam() {
  const [teams, setTeams] = useState<{ id: string; name: string; plan: string | null }[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/auth/teams").then(async (r) => {
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? "The sign-in expired. Start again.");
      setTeams(b.teams);
      setPick(b.teams[0]?.id ?? null);
    }).catch((e: Error) => setError(e.message));
  }, []);
  async function finish(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await fetch("/api/auth/finish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: pick }) }).catch(() => null);
    const b = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok) navigate("/report");
    else { setError(b.error ?? "Couldn't connect. Try again."); setBusy(false); }
  }
  return (
    <Shell>
      <div className="mx-auto max-w-2xl pt-10 sm:pt-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Choose a team</h1>
        <p className="mt-2 text-muted-foreground">Your Netlify account can see more than one team. Runway follows one team at a time.</p>
        <Card className="mt-8">
          <CardContent>
            {!teams && !error && <div className="space-y-2"><Skeleton className="h-11" /><Skeleton className="h-11" /></div>}
            {teams && (
              <form onSubmit={finish} className="grid gap-4">
                <fieldset className="grid gap-2">
                  <legend className="sr-only">Team</legend>
                  {teams.map((t) => (
                    <label key={t.id} className="flex min-h-11 items-center gap-3 rounded-md border px-3 text-sm has-[:checked]:border-primary">
                      <input type="radio" name="team" className="accent-[var(--primary)]" checked={pick === t.id} onChange={() => setPick(t.id)} />
                      <span className="font-medium">{t.name}</span>
                      {t.plan && <span className="ml-auto text-xs text-muted-foreground">{t.plan}</span>}
                    </label>
                  ))}
                </fieldset>
                <Button type="submit" disabled={busy || !pick} className="h-11 sm:h-9 sm:justify-self-start">{busy && <Loader2 className="animate-spin" />} Connect this team</Button>
              </form>
            )}
            {error && (
              <div className="space-y-3">
                <p role="alert" className="text-sm text-destructive">{error}</p>
                <Button asChild variant="outline"><a href="/connect" onClick={onLink}>Start again</a></Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <Footer />
    </Shell>
  );
}
