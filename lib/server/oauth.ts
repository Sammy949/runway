// "Continue with Netlify": OAuth2 authorization code flow, server side.
// Endpoints from Netlify's official example (netlify-labs/oauth-example): authorize on app.netlify.com,
// token exchange on api.netlify.com/oauth/token with the client secret. The access token never reaches the browser.

import { timingSafeEqual } from "node:crypto";
import { cookie, readCookie } from "./session.ts";

export const AUTHORIZE_URL = "https://app.netlify.com/authorize";
export const TOKEN_URL = "https://api.netlify.com/oauth/token";
export const CALLBACK_PATH = "/api/auth/callback";
export const STATE_COOKIE = "rw_oauth_state";
export const PENDING_COOKIE = "rw_oauth_pending";
const TEN_MIN = 600;

type Env = Record<string, string | undefined>;
export type OAuthConfig = { clientId: string; clientSecret: string };

export function oauthConfig(env: Env = process.env): OAuthConfig | null {
  const clientId = env.NETLIFY_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.NETLIFY_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export const redirectUri = (origin: string) => `${origin}${CALLBACK_PATH}`;

export function authorizeUrl(cfg: OAuthConfig, origin: string, state: string): string {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirectUri(origin));
  u.searchParams.set("state", state);
  return u.toString();
}

export async function exchangeCode(cfg: OAuthConfig, code: string, origin: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const r = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri(origin) }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await r.json().catch(() => null)) as { access_token?: string; error?: string; error_description?: string } | null;
  if (!r.ok || !body?.access_token) throw new Error(`token exchange ${r.status}: ${body?.error ?? "no access_token"}${body?.error_description ? ` (${body.error_description.slice(0, 120)})` : ""}`);
  return body.access_token;
}

export const stateCookie = (state: string) => cookie(STATE_COOKIE, state, TEN_MIN, "/api/auth");
export const pendingCookie = (enc: string) => cookie(PENDING_COOKIE, encodeURIComponent(enc), TEN_MIN, "/api/auth");
export const clearAuthCookies = () => [cookie(STATE_COOKIE, "", 0, "/api/auth"), cookie(PENDING_COOKIE, "", 0, "/api/auth")];
export const readPending = (req: Request) => {
  const v = readCookie(req, PENDING_COOKIE);
  return v ? decodeURIComponent(v) : null;
};

/** The state Netlify sent back must equal the one we set in the cookie (blocks forged callbacks). */
export function stateMatches(req: Request, returned: string | null): boolean {
  const expected = readCookie(req, STATE_COOKIE);
  if (!expected || !returned) return false;
  const a = Buffer.from(expected), b = Buffer.from(returned);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 302 with any number of Set-Cookie headers. */
export function redirect(location: string, cookies: string[] = []): Response {
  const h = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers: h });
}
