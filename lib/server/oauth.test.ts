import { describe, expect, test } from "bun:test";
import { authorizeUrl, exchangeCode, oauthConfig, pendingCookie, readPending, redirect, stateCookie, stateMatches } from "./oauth.ts";
import { decryptToken, encryptToken } from "./crypto.ts";

// Test-only key so the suite runs on a fresh clone without .env
process.env.RUNWAY_TOKEN_KEY ??= Buffer.alloc(32, 7).toString("base64");

const cfg = { clientId: "cid", clientSecret: "csecret" };
const reqWith = (cookieHeader: string) => new Request("https://x.test/api/auth/callback", { headers: { cookie: cookieHeader } });
const cookieValue = (setCookie: string) => setCookie.split(";")[0];

describe("oauth", () => {
  test("disabled unless both client id and secret are set", () => {
    expect(oauthConfig({})).toBeNull();
    expect(oauthConfig({ NETLIFY_OAUTH_CLIENT_ID: "a" })).toBeNull();
    expect(oauthConfig({ NETLIFY_OAUTH_CLIENT_ID: "a", NETLIFY_OAUTH_CLIENT_SECRET: "b" })).toEqual({ clientId: "a", clientSecret: "b" });
  });

  test("authorize URL carries client id, code flow, exact redirect and state", () => {
    const u = new URL(authorizeUrl(cfg, "http://localhost:8888", "st4te"));
    expect(u.origin + u.pathname).toBe("https://app.netlify.com/authorize");
    expect(Object.fromEntries(u.searchParams)).toEqual({ client_id: "cid", response_type: "code", redirect_uri: "http://localhost:8888/api/auth/callback", state: "st4te" });
    expect(u.toString()).not.toContain("csecret");
  });

  test("code exchange posts the authorization_code grant and returns the token", async () => {
    let seen: { url: string; body: string } | null = null;
    const f = (async (url: string, init: RequestInit) => { seen = { url, body: String(init.body) }; return Response.json({ access_token: "tok", token_type: "Bearer" }); }) as unknown as typeof fetch;
    expect(await exchangeCode(cfg, "c0de", "https://runway.test", f)).toBe("tok");
    expect(seen!.url).toBe("https://api.netlify.com/oauth/token");
    expect(Object.fromEntries(new URLSearchParams(seen!.body))).toEqual({ grant_type: "authorization_code", code: "c0de", client_id: "cid", client_secret: "csecret", redirect_uri: "https://runway.test/api/auth/callback" });
  });

  test("a failed exchange throws without leaking the secret", async () => {
    const f = (async () => Response.json({ error: "invalid_grant" }, { status: 400 })) as unknown as typeof fetch;
    const e = await exchangeCode(cfg, "bad", "https://r.test", f).catch((x: Error) => x);
    expect(String(e)).toContain("invalid_grant");
    expect(String(e)).not.toContain("csecret");
  });

  test("state must match the cookie exactly", () => {
    const c = cookieValue(stateCookie("abc123"));
    expect(stateMatches(reqWith(c), "abc123")).toBe(true);
    expect(stateMatches(reqWith(c), "abc124")).toBe(false);
    expect(stateMatches(reqWith(c), "abc")).toBe(false);
    expect(stateMatches(reqWith(""), "abc123")).toBe(false);
    expect(stateMatches(reqWith(c), null)).toBe(false);
  });

  test("auth cookies are HttpOnly, scoped to /api/auth, short-lived", () => {
    const c = stateCookie("s");
    expect(c).toContain("HttpOnly");
    expect(c).toContain("Path=/api/auth");
    expect(c).toContain("Max-Age=600");
    expect(c).toContain("SameSite=Lax");
  });

  test("pending token survives encrypt -> cookie -> read -> decrypt", async () => {
    const enc = await encryptToken("nfp_example_oauth_token_value");
    const back = readPending(reqWith(cookieValue(pendingCookie(enc))));
    expect(await decryptToken(back!)).toBe("nfp_example_oauth_token_value");
  });

  test("redirect sends every cookie", () => {
    const r = redirect("/report", ["a=1; Path=/", "b=2; Path=/"]);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/report");
    expect(r.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"]);
  });
});
