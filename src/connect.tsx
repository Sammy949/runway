// Connect page: a three-step wizard. Nothing is saved until the token is submitted in step 3.
import { useState } from "react";
import { ArrowLeft, Check, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Stepper, StepperContent, StepperIndicator, StepperItem, StepperNav, StepperPanel,
  StepperSeparator, StepperTitle, StepperTrigger,
} from "@/components/reui/stepper";
import { Connect, Footer, Shell, onLink, useConnected } from "./App.tsx";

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

export function ConnectPage() {
  const [step, setStep] = useState(1);
  const connected = useConnected();
  return (
    <Shell>
      <div className="mx-auto max-w-2xl pt-10 sm:pt-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Connect a Netlify team</h1>
        <p className="mt-2 text-muted-foreground">Three short steps. Nothing is saved until the last one.</p>
        {connected && (
          <p className="mt-4 rounded-lg border bg-card p-3 text-sm">A team is already connected. <a href="/report" onClick={onLink} className="font-medium text-primary hover:underline">Open its report</a></p>
        )}
        <Stepper value={step} onValueChange={setStep} indicators={completed} className="mt-8">
          <StepperNav className="mb-6">
            {STEPS.map((s, i) => (
              <StepperItem key={s.title} step={i + 1}>
                <StepperTrigger className="gap-2">
                  <StepperIndicator className="size-7 text-sm">{i + 1}</StepperIndicator>
                  <StepperTitle className="hidden sm:block group-data-[state=inactive]/step:text-muted-foreground">{s.title}</StepperTitle>
                </StepperTrigger>
                {i < STEPS.length - 1 && <StepperSeparator className="mx-3 group-data-[state=completed]/step:bg-primary" />}
              </StepperItem>
            ))}
          </StepperNav>
          <StepperPanel>
            <Card>
              <StepperContent value={1} className="flex flex-col gap-4">
                <CardHeader><CardTitle>What Runway does with a token</CardTitle><CardDescription>It reads usage numbers, once a day.</CardDescription></CardHeader>
                <CardContent className="space-y-5"><Reads /><Kept compact /></CardContent>
              </StepperContent>
              <StepperContent value={2} className="flex flex-col gap-4">
                <CardHeader><CardTitle>Create a token for Runway</CardTitle><CardDescription>In your Netlify user settings.</CardDescription></CardHeader>
                <CardContent className="space-y-5"><Honest /><CreateToken /></CardContent>
              </StepperContent>
              <StepperContent value={3} className="flex flex-col gap-4">
                <CardHeader><CardTitle>Paste it and connect</CardTitle><CardDescription>Runway checks the token with Netlify, then reads the last 90 days. That takes under a minute.</CardDescription></CardHeader>
                <CardContent><Connect bare /></CardContent>
              </StepperContent>
              <CardFooter className="border-t"><div className="w-full"><StepButtons step={step} setStep={setStep} last={step === 3} /></div></CardFooter>
            </Card>
          </StepperPanel>
        </Stepper>
      </div>
      <Footer />
    </Shell>
  );
}

