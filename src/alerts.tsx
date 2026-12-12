// Opt-in email alerts. Offered where the reason is visible (notes/research-alert-placement.md):
// a quiet line under the verdict, plus contextual offers when something is wrong (a finding, a stuck team).
import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Bell, BellRing, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type State = { email: string | null; sender: "test" | "domain" | "log" };
type Saved = { ok?: boolean; email?: string | null; sent?: boolean; note?: string; error?: string };
type Busy = "save" | "test" | "off" | null;

function useAlertsState() {
  const [s, setS] = useState<State | null>(null);
  const [suggested, setSuggested] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/alerts").then((r) => (r.ok ? r.json() : Promise.reject())).then((d: State) => {
      setS(d);
      if (!d.email) fetch("/api/alerts?suggest=1").then((r) => r.json()).then((x) => setSuggested(x.suggested ?? null), () => {});
    }, () => setFailed(true));
  }, []);

  async function call(kind: Exclude<Busy, null>, body?: object): Promise<boolean> {
    setBusy(kind);
    setError(null);
    const r = await fetch("/api/alerts", { method: kind === "off" ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    const d: Saved = r ? await r.json().catch(() => ({})) : {};
    setBusy(null);
    if (!r?.ok) {
      if (kind === "save") setError(d.error ?? "Couldn't save. Try again.");
      else toast(d.error ?? "Something went wrong. Try again.");
      return false;
    }
    setS((p) => p && { ...p, email: d.email ?? null });
    if (kind === "off") toast("Alerts are off.");
    else toast(d.note ?? (d.sent ? `Alerts are on. Sent a test to ${d.email}.` : kind === "save" ? "Alerts are on." : "Test written to the server log."));
    return true;
  }
  return { s, suggested, failed, busy, error, call };
}
type Alerts = ReturnType<typeof useAlertsState>;

const Ctx = createContext<{ a: Alerts; teamName: string } | null>(null);

/** Wrap a connected team's report. Outside it (sample, landing) every alerts element renders nothing. */
export function AlertsProvider({ teamName, children }: { teamName: string; children: ReactNode }) {
  const a = useAlertsState();
  return <Ctx.Provider value={{ a, teamName }}>{children}</Ctx.Provider>;
}

/** The dialog every alerts trigger opens: the opt-in form, or the current address with test and off. */
function AlertsDialog({ trigger, id }: { trigger: ReactNode; id: string }) {
  const c = useContext(Ctx)!;
  const { s, suggested, busy, error, call } = c.a;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string | null>(null); // null until the user types: show the suggestion
  if (!s) return null;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (await call("save", { email: (value ?? suggested ?? "").trim() })) setOpen(false);
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setValue(null); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="gap-5 p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{s.email ? "Email alerts are on" : "Email alerts"}</DialogTitle>
          <DialogDescription className="text-pretty">
            {s.email ? <>Sending to <span className="font-medium break-all text-foreground">{s.email}</span>.</> : "Before credits run out, when usage jumps, or if Netlify flags the team. At most once a day."}
          </DialogDescription>
        </DialogHeader>
        {s.sender === "test" && (
          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-pretty">
            Email is in test mode on this deploy: only the site owner's address receives alerts. Any other address won't get them.
          </p>
        )}
        {s.email ? (
          <>
            <DialogFooter className="-mx-6 -mb-6 px-6">
              <Button variant="ghost" className="max-sm:h-11" disabled={busy !== null} onClick={async () => { if (await call("off")) setOpen(false); }}>
                {busy === "off" && <Loader2 className="animate-spin" />} Turn off alerts
              </Button>
              <Button variant="secondary" className="max-sm:h-11" disabled={busy !== null} onClick={() => call("test", { test: true })}>
                {busy === "test" && <Loader2 className="animate-spin" />} Send a test
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="grid gap-5" noValidate>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-email`}>Email</Label>
              <Input id={`${id}-email`} name="email" type="email" autoComplete="email" required value={value ?? suggested ?? ""} onChange={(e) => setValue(e.target.value)}
                aria-invalid={error ? true : undefined} aria-describedby={`${id}-hint`} className="h-10 max-sm:h-11" />
              <p id={`${id}-hint`} className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
                {error ?? "Unsubscribe any time."}
              </p>
            </div>
            <DialogFooter className="-mx-6 -mb-6 px-6">
              <DialogClose asChild><Button type="button" variant="ghost" className="max-sm:h-11">Not now</Button></DialogClose>
              <Button type="submit" className="max-sm:h-11" disabled={busy !== null}>
                {busy === "save" && <Loader2 className="animate-spin" />} Turn on alerts
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** B: under the verdict. An offer while alerts are off (stronger when sites are about to pause), a status once on. */
export function AlertsLine({ urgent = false }: { urgent?: boolean }) {
  const c = useContext(Ctx);
  if (!c || c.a.failed || !c.a.s || c.a.s.sender === "log") return null; // no mail key on this deploy: don't promise email
  const email = c.a.s.email;
  return (
    <div className="mt-6">
      <AlertsDialog id="alerts-line" trigger={email ? (
        <Button variant="ghost" size="sm" className="-ml-2.5 max-w-full text-muted-foreground max-sm:h-11">
          <BellRing className="text-primary" /><span className="truncate">Alerts on, sent to {email}</span>
        </Button>
      ) : (
        <Button variant={urgent ? "default" : "outline"} size="sm" className={cn("max-sm:h-11", !urgent && "bg-card shadow-none")}>
          <Bell /> Email me days before credits run out
        </Button>
      )} />
    </div>
  );
}

/** G: a quiet offer next to something that went wrong. Only while alerts are off. */
export function AlertsOffer({ label, className }: { label: string; className?: string }) {
  const c = useContext(Ctx);
  if (!c || !c.a.s || c.a.s.email || c.a.s.sender === "log") return null;
  return (
    <div className={className}>
      <AlertsDialog id={`alerts-${label.length}`} trigger={
        <Button variant="link" size="sm" className="h-auto px-0 text-sm font-medium max-sm:min-h-11"><Bell />{label}</Button>
      } />
    </div>
  );
}
