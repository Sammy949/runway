// Provider boundary. Configured only by environment variables, never by personal credentials.
//
// RUNWAY_AI_PROVIDER  anthropic (default) | openai | fixture | off
// RUNWAY_AI_MODEL     defaults: anthropic claude-haiku-5-5, openai gpt-6-luna
// RUNWAY_AI_BASE_URL / RUNWAY_AI_API_KEY  optional explicit endpoint (e.g. an OpenAI-compatible provider).
//   If unset, Netlify AI Gateway's own variables are used (NETLIFY_AI_GATEWAY_URL / _KEY), which Netlify
//   injects into deployed functions. We deliberately don't read ANTHROPIC_API_KEY / OPENAI_API_KEY, so a
//   personal key in someone's shell is never picked up by accident.
//
// Note: on Netlify's free plan the gateway refuses calls from local dev (403 free_direct_disabled) but works
// from deployed functions. Use RUNWAY_AI_PROVIDER=fixture locally to exercise the AI path offline.

export type CompleteOpts = { maxTokens?: number; task?: "summary" | "plan" };
export type Llm = { provider: string; model: string; complete(system: string, user: string, opts?: CompleteOpts): Promise<string> };

type Env = Record<string, string | undefined>;
const TIMEOUT_MS = 15_000;

export function llmFromEnv(env: Env = process.env, fetchImpl: typeof fetch = fetch): Llm | null {
  const provider = (env.RUNWAY_AI_PROVIDER || "anthropic").toLowerCase();
  if (provider === "off") return null;
  if (provider === "fixture") return fixtureLlm();
  const base = (env.RUNWAY_AI_BASE_URL || env.NETLIFY_AI_GATEWAY_URL || "").replace(/\/+$/, "");
  const key = env.RUNWAY_AI_API_KEY || env.NETLIFY_AI_GATEWAY_KEY || "";
  if (!base || !key) return null;

  if (provider === "anthropic") {
    const model = env.RUNWAY_AI_MODEL || "claude-haiku-5-5";
    return {
      provider, model,
      async complete(system, user, opts) {
        const r = await fetchImpl(`${base}/v1/messages`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
          // Newer Claude models think by default and can spend the whole budget before writing; a 60-word note needs no thinking.
          body: JSON.stringify({ model, max_tokens: opts?.maxTokens ?? 300, thinking: { type: "disabled" }, system, messages: [{ role: "user", content: user }] }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = (await r.json().catch(() => null)) as any;
        if (!r.ok) throw new Error(`AI ${r.status}: ${body?.error?.code ?? body?.error?.type ?? "error"}${body?.error?.message ? ` (${String(body.error.message).slice(0, 160)})` : ""}`);
        return String(body?.content?.find((c: any) => c.type === "text")?.text ?? "");
      },
    };
  }
  if (provider === "openai") {
    const model = env.RUNWAY_AI_MODEL || "gpt-6-luna";
    return {
      provider, model,
      async complete(system, user, opts) {
        const r = await fetchImpl(`${base}/v1/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body: JSON.stringify({ model, max_tokens: opts?.maxTokens ?? 200, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = (await r.json().catch(() => null)) as any;
        if (!r.ok) throw new Error(`AI ${r.status}: ${body?.error?.code ?? body?.error?.type ?? "error"}${body?.error?.message ? ` (${String(body.error.message).slice(0, 160)})` : ""}`);
        return String(body?.choices?.[0]?.message?.content ?? "");
      },
    };
  }
  throw new Error(`Unknown RUNWAY_AI_PROVIDER "${provider}"`);
}

/** Offline stand-in: deterministic, network-free, and always passes the validator. */
export function fixtureLlm(): Llm {
  return {
    provider: "fixture", model: "fixture",
    async complete(_system, user, opts) {
      if (opts?.task === "plan") {
        const { fixturePlan } = await import("./plan.ts");
        return JSON.stringify(fixturePlan(JSON.parse(user)));
      }
      const { templateSummary } = await import("./template.ts");
      return templateSummary(JSON.parse(user));
    },
  };
}
