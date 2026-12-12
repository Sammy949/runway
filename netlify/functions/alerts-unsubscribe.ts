import type { Config } from "@netlify/functions";
import { verifyUnsubscribeSignature } from "../../lib/server/crypto.ts";
import { db } from "../../lib/server/db.ts";

// The link in every alert email. GET shows a confirm button (mail scanners open links, so GET must not change
// anything); POST turns alerts off, from that button or from the mail client's one-click unsubscribe (RFC 8058).
export default async (req: Request) => {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  const s = url.searchParams.get("s");
  const teamId = /^\d+$/.test(t) ? Number(t) : NaN;
  if (!Number.isSafeInteger(teamId) || !(await verifyUnsubscribeSignature(teamId, s))) return page("This link isn't valid", "<p>It may have been cut off. Open the report and turn alerts off there.</p>", 400);
  if (req.method === "POST") {
    await db()`UPDATE teams SET alert_email_enc = NULL WHERE id = ${teamId}`;
    return page("Alerts are off", "<p>Runway won't email you about this team again. You can turn alerts back on from the report.</p>");
  }
  return page("Turn off Runway alerts?", `<form method="post"><button type="submit">Turn off alerts</button></form>`);
};

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f8f9;color:#14201f;font:16px/1.55 system-ui,sans-serif}main{max-width:420px;padding:32px;background:#fff;border-radius:12px}h1{font-size:20px;margin:0 0 8px}p{margin:0 0 16px;color:#4a5856}a{color:#0b6b66}button{min-height:44px;padding:0 18px;border:0;border-radius:8px;background:#0b6b66;color:#fff;font:inherit;font-weight:600;cursor:pointer}button:focus-visible{outline:2px solid #14201f;outline-offset:2px}</style></head>
<body><main><h1>${title}</h1>${body}<p><a href="/report">Back to Runway</a></p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );

export const config: Config = { path: "/api/alerts/unsubscribe", method: ["GET", "POST"] };
