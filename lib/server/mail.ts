// Email sending behind a small adapter. Resend when RESEND_API_KEY is set; otherwise the email is written to the
// function log, so local dev and forks work with no account and no network.

export type Mail = { to: string; subject: string; text: string; html: string; headers?: Record<string, string>; idempotencyKey?: string };
export type Mailer = { name: "resend" | "log"; from: string; send(m: Mail): Promise<{ id: string | null }> };

// Resend's shared test sender. Without a verified domain it only delivers to the Resend account's own address.
export const TEST_SENDER = "Runway <onboarding@resend.dev>";

/** "s***@example.com": enough to recognise in logs, not enough to harvest. */
export const maskEmail = (e: string) => e.replace(/^(.)[^@]*/, "$1***");

export function mailerFromEnv(env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): Mailer {
  const from = env.RUNWAY_MAIL_FROM || TEST_SENDER;
  const key = env.RESEND_API_KEY;
  if (!key) {
    return {
      name: "log", from,
      async send(m) {
        console.log(`[mail] not sent (no RESEND_API_KEY) to=${maskEmail(m.to)} subject=${JSON.stringify(m.subject)}\n${m.text}`);
        return { id: null };
      },
    };
  }
  return {
    name: "resend", from,
    async send(m) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`, "Content-Type": "application/json",
          ...(m.idempotencyKey ? { "Idempotency-Key": m.idempotencyKey.slice(0, 256) } : {}),
        },
        body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html, headers: m.headers }),
      });
      const body = await res.text();
      if (!res.ok) throw new Error(`Resend ${res.status}: ${body.slice(0, 200)}`);
      const id = (JSON.parse(body) as { id?: string }).id ?? null;
      console.log(`[mail] sent id=${id} to=${maskEmail(m.to)}`);
      return { id };
    },
  };
}

export const isEmail = (s: string) => s.length <= 254 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(s);
