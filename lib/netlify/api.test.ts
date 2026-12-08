import { expect, test } from "bun:test";
import { netlifyClient, NetlifyApiError } from "./api.ts";

const accountsJson = JSON.stringify([{ id: "a1", slug: "s", name: "Team", current_billing_period_start: "2026-12-03T00:00:00Z", next_billing_period_start: "2027-01-03T00:00:00Z" }]);

function fakeFetch(steps: (() => Response)[]) {
  let i = 0;
  const f = (async () => {
    const step = steps[Math.min(i++, steps.length - 1)];
    return step();
  }) as unknown as typeof fetch;
  return { f, calls: () => i };
}

test("retries a network error, then succeeds", async () => {
  const { f, calls } = fakeFetch([
    () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }); },
    () => new Response(accountsJson),
  ]);
  const [a] = await netlifyClient("t", f).accounts();
  expect(a.slug).toBe("s");
  expect(calls()).toBe(2);
});

test("retries 429, does not retry 401", async () => {
  const r = fakeFetch([() => new Response("slow down", { status: 429 }), () => new Response(accountsJson)]);
  expect((await netlifyClient("t", r.f).accounts()).length).toBe(1);
  const u = fakeFetch([() => new Response("nope", { status: 401 })]);
  const e = await netlifyClient("t", u.f).accounts().catch((x) => x);
  expect(e).toBeInstanceOf(NetlifyApiError);
  expect(e.status).toBe(401);
  expect(u.calls()).toBe(1);
});

test("gives up after retries and reports the cause", async () => {
  const { f, calls } = fakeFetch([() => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "EAI_AGAIN", message: "getaddrinfo EAI_AGAIN" } }); }]);
  const e = await netlifyClient("t", f).accounts().catch((x) => x);
  expect(e.status).toBe(0);
  expect(e.message).toContain("EAI_AGAIN");
  expect(calls()).toBe(4);
}, 10_000);

test("fails loudly when a field changes type", async () => {
  const { f } = fakeFetch([() => new Response(JSON.stringify({ plan_credits: { used: "abc", available: "1", total: "1" } }))]);
  await expect(netlifyClient("t", f).credits("s")).rejects.toThrow("expected number");
});
