import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { onLink, Shell } from "./App.tsx";

// Confirmed against docs.netlify.com "Personal user settings" (updated 10 Dec 2026), which links
// app.netlify.com/user/applications#personal-access-tokens. Netlify's public API has no revoke endpoint.
export const NETLIFY_APPLICATIONS_URL = "https://app.netlify.com/user/applications";

/** Passed through history.state by the disconnect handler; absent on a direct visit or reload. */
export type DisconnectedState = { team: string; requestDays: number } | null;

export function DisconnectedPage() {
  const s = (history.state ?? null) as DisconnectedState;
  const deleted = [
    "The access token Runway used to read your usage",
    s && s.requestDays > 0 ? `Your saved usage history and ${s.requestDays} ${s.requestDays === 1 ? "day" : "days"} of request history` : "Your saved usage and request history",
    "Notes, plans and alert settings, including the alert email address. No more alerts will be sent.",
  ];

  return (
    <Shell>
      <div className="grid min-h-[60vh] place-items-center py-10">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <CardTitle className="text-xl"><h1>{s ? `${s.team} is disconnected` : "Team disconnected"}</h1></CardTitle>
            <CardDescription>Runway deleted everything it stored for this team:</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 text-sm">
            <ul className="list-disc space-y-1.5 pl-5">
              {deleted.map((d) => <li key={d}>{d}</li>)}
            </ul>

            <section aria-labelledby="revoke" className="space-y-2 rounded-lg bg-muted/60 p-4">
              <h2 id="revoke" className="font-medium">One step left in Netlify</h2>
              <p className="text-muted-foreground">Runway no longer has the token. To make sure it can't be used at all, remove it in Netlify too. Open Applications in your Netlify user settings, then:</p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>If you used <span className="text-foreground">Continue with Netlify</span>: under Authorized applications, choose Options, then Revoke access for Runway.</li>
                <li>If you pasted a <span className="text-foreground">personal access token</span>: delete it under Personal access tokens.</li>
              </ul>
              <Button asChild className="mt-2 max-sm:h-11">
                <a href={NETLIFY_APPLICATIONS_URL} target="_blank" rel="noreferrer">
                  Open Netlify applications <ExternalLink aria-hidden="true" />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </Button>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-4">
              <p className="text-muted-foreground">Thanks for trying Runway.</p>
              <div className="flex gap-4">
                <a href="/" onClick={onLink} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline sm:min-h-0">Back to Runway</a>
                <a href="/connect" onClick={onLink} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline sm:min-h-0">Connect again</a>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </Shell>
  );
}
