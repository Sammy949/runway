# Runway for Netlify

**Know before your sites go down.** When a Netlify team runs out of credits, every site on the team pauses. Runway
forecasts the day it happens, shows which project is spending, flags what changed overnight, and plans what to cut
to reach the reset.

Netlify's billing page shows how many credits are left. It doesn't say when they run out, which project is to blame,
or that a bot hit one of your sites last night. Per-site request data in Netlify only reaches back 24 hours, so a
spike has nothing to compare against. Runway reads the team's usage every morning, keeps it in Netlify Database, and
turns it into a short report.

- **Live:** https://runway-for-netlify.netlify.app
- **Demo video (75 s):** https://youtu.be/P6I6J9iYqlY
- **Start here, no sign-in:** [the sample report](https://runway-for-netlify.netlify.app/sample) for a made-up team
  whose side project was hit by bots overnight. Press **Make a plan to reach the reset**.
- **Your own team:** **Continue with Netlify** at [/connect](https://runway-for-netlify.netlify.app/connect), or paste a
  personal access token. Disconnecting deletes everything Runway stored.
- **Tests:** 115, `bun test`
- Jump to: [Submission checklist](#submission-checklist), [How Netlify Database is used](#how-netlify-database-is-used),
  [The model proposes, Runway decides](#the-model-proposes-runway-decides), [Claims to code](#claims-to-code),
  [Honest limits](#honest-limits)

![The sample report: "Sites pause Sat 19 Dec." in red, a morning note written by Claude and checked by Runway, tiles for credits left, burn rate, reset date and biggest project, and the planner with its balance chart](docs/assets/report.png)

> Built for [Netlify Unwrapped](https://www.netlify.com/unwrapped/), week 2 (8 to 14 December 2026), **Work tools**
> theme: "something your team will open every morning". Primitive: **Netlify Database**. It also uses Netlify AI Gateway.

## Submission checklist

| Criterion | Where to see it |
| --- | --- |
| Theme: work tools | A morning report for the people who pay for a Netlify team. A daily snapshot runs at 05:00 UTC; [alerts](#what-it-does) email you only when something changes. |
| Netlify Database powers a core feature | Every report is built from the database, and three features exist only because of what Runway keeps: request history per project (Netlify keeps 24 hours), the overnight spike checks, and rescue plans that cut a specific project's requests. [Details](#how-netlify-database-is-used). |
| Creativity | The model writes and plans; deterministic code checks every number and prices every step before anything is shown. [Details](#the-model-proposes-runway-decides). |
| Polish | Light, responsive report (checked at 390 px and 1440 px), keyboard focus on every control, loading, empty and error states, and a sample team so judges see a full story without connecting anything. |
| Works without a login | [/sample](https://runway-for-netlify.netlify.app/sample) runs the same code path as a real team, with synthetic data. |
| New work | Everything here was written from 8 December 2026. See [What existed before](#what-existed-before-the-hackathon). |

## What it does

1. **Forecast.** Credits left divided by a weighted daily burn (recent days count more) gives the day sites pause.
   If that's before the reset, the headline is the pause date in red. The balance chart shades the paused stretch.
2. **Planner.** "Spend under N a day to reach the reset." A slider and presets (this pace, a normal day, period
   average, reset-safe) move the forecast line, so you can see what any pace buys.
3. **Rescue plan.** One button asks Claude for 1 to 4 cuts. Runway prices each one from the team's own numbers,
   re-runs the forecast, and says whether the plan reaches the reset or how far it moves the pause.
4. **What's using credits.** This period by meter (bandwidth, requests, compute, deploys, AI), day by day for two
   weeks, and per project for the costs Netlify splits by project.
5. **Overnight.** Yesterday against the week before: bot spikes in requests, bandwidth spikes, deploy loops, a jump
   in total burn, a jump in AI spend.
6. **Stuck pauses.** If Netlify still flags the team as over its limit while credits are left (a known problem after
   a reset or top-up), Runway says so and writes the support ticket for you.
7. **Alerts.** Opt-in email when the runway drops under 7 or 3 days, when a spike happens, or when the team is
   flagged. Each alert goes once, and at most one email goes out a day.

<p>
  <img src="docs/assets/plan.png" alt="A rescue plan on the sample report: Claude proposes cutting Side Project's bandwidth by 90%, its requests by 60% and pausing its production deploys; Runway shows what each step saves a day and that the plan gets the team to the reset" width="49%">
  <img src="docs/assets/overnight-requests.png" alt="The Overnight card flags Side Project's bot spike; below it, Requests by project shows 14 days of per-project requests that Runway kept in its database, which Netlify keeps for 24 hours" width="49%">
</p>

## How Netlify Database is used

Runway is a database app: the morning report is a query over what earlier snapshots stored. Schema:
[`netlify/database/migrations/`](netlify/database/migrations/).

| Table | What it holds | What depends on it |
| --- | --- | --- |
| `teams` | Team, encrypted token, live balance, billing period, Netlify's limit flags, snapshot state | Every report; the stuck-pause check |
| `team_daily` | Credits per day by meter, backfilled 90 days on connect | Forecast, burn chart, burn and AI jump checks |
| `projects`, `project_daily` | Per-site production deploys and bandwidth bytes per day | Which projects, deploy loops, bandwidth spikes, plan pricing |
| `project_hourly` | Per-site requests per hour, by status code | **Request history Netlify doesn't keep** (its per-site data covers 24 hours): the "Requests by project" card, bot-spike detection, per-project request cuts in plans |
| `anomalies` | Each finding with its evidence | Overnight card, alert emails |
| `summaries`, `sample_summaries` | The morning note, whether it passed the check, and why not | Page views read the note; the model is never called on a page view |
| `plans` | The model's proposed steps, as proposed | Re-priced against today's numbers on every read, so a stored plan never goes stale |
| `alerts_sent` | Each alert key sent | Each alert goes out once |
| `sessions` | SHA-256 of each session cookie | Sign-in; the cookie itself is never stored |

Deleting a team cascades through every table. Disconnect in the app runs exactly that.

## The model proposes, Runway decides

Two features use Claude Haiku 5.5 through Netlify AI Gateway. In both, the model gets a small JSON object of facts
Runway already worked out, never raw data, and nothing it writes reaches the page unchecked.

- **The morning note.** Runway writes the first sentence itself, from the forecast: when credits run out and how long
  sites stay paused. Code then picks one lead finding (a project with an overnight spike, otherwise the biggest project)
  and the model gets only that finding and the unit costs, no team totals and no other projects. It writes the rest in
  at most 30 words. Every number in its part must appear in those facts, and names like "Dana42's team" are removed
  before numbers are read, so a digit in a name can't pass as a fact. A reply that is too long gets one retry with its
  word count; a wrong number goes straight to Runway's own sentence, and the page says why. Click "Written by Runway
  and Claude Haiku 5.5, checked against your data" under the note to see which part each wrote and each number next
  to the fact it matched.
- **The rescue plan.** The model picks steps from a closed list (cut a project's bandwidth or requests by a
  percentage, deploy a project at most N times a week, cut a team-wide meter). Runway rejects unknown projects, cuts
  outside 5 to 90%, targets that aren't cuts, and reasons that quote numbers it never gave. It then works out what
  each step saves from the same weighted daily rates the forecast uses: those parts add up exactly to the burn rate,
  so the new pace is the old pace minus the savings, and the forecast runs again. The plan only claims to reach the
  reset if the arithmetic says so.

![The "How this note was checked" dialog: each number and date in the morning note (Sat 19 Dec, Sun 27 Dec, 168, 30, 250,000, 1,992) next to the fact it matched](docs/assets/note-check.png)

During development, with the real model on the sample team, the first plan prompt produced one plan that was rejected
for writing "about 2,000" requests (the data says 1,992). The current plan prompt passed 5 of 5 runs, and each plan
reached the reset.

The first version of the note prompt, which asked the model for the whole note in 45 words, failed 0 of 5 runs on
length, and every run opened with the team's name. One also paired two real numbers into a false claim ("30% of the
team's 169 credits"; 169 was the team-wide remainder, not the total). Runway now writes the date sentence itself and
the model writes the rest from one lead finding: 5 of 5 passed, all 5 after one retry (first replies were 31 to 39
words, retries 27 to 30). No run fell back to Runway's own note.

In my testing, the gateway refused local dev calls on the free plan, so use `RUNWAY_AI_PROVIDER=fixture` locally. It
uses a deterministic stand-in that goes through the same checks.

## Claims to code

| Claim | Where | Test |
| --- | --- | --- |
| Every number in the model's part of the note is in the facts it was given, or Runway's own note is shown | [`lib/ai/validate.ts`](lib/ai/validate.ts), [`lib/ai/summary.ts`](lib/ai/summary.ts) | `validator` and `summarize` tests in [`lib/ai/ai.test.ts`](lib/ai/ai.test.ts) |
| Runway, not the model, writes the date sentence and picks the lead finding | [`lib/ai/note.ts`](lib/ai/note.ts) | `lead finding and opening` in `ai.test.ts` |
| The validator and the check dialog read numbers the same way, with names removed first | [`lib/ai/numbers.ts`](lib/ai/numbers.ts), used by `validate.ts` and `checks.ts` | `names with digits` in `ai.test.ts` |
| Too long gets one retry; a wrong number gets none | `summarize` in `lib/ai/summary.ts` | `too long: one retry...`, `a wrong number goes straight to Runway's note` |
| The report waits for the first full read | [`lib/server/read-state.ts`](lib/server/read-state.ts) | [`lib/server/read-state.test.ts`](lib/server/read-state.test.ts) |
| The check shown on the page lists each number and its fact | [`lib/ai/checks.ts`](lib/ai/checks.ts) | `checks shown on the page` in `ai.test.ts` |
| A plan's parts add up to the forecast's burn rate | `planBasis` in [`lib/domain/plan.ts`](lib/domain/plan.ts) | `parts add up to the forecast's burn rate` in [`lib/domain/plan.test.ts`](lib/domain/plan.test.ts) |
| Runway, not the model, prices each step | `simulate` in `lib/domain/plan.ts` | `prices each action...`, `deploy cut saves 15 credits per deploy avoided` |
| Invalid plans are never shown | `simulate` | `rejects unknown project`, `pct over 90`, `invented number in why` and four more |
| Only successful, non-skipped production deploys cost credits | `isBillableDeploy` in [`lib/domain/credits.ts`](lib/domain/credits.ts) | `only successful, non-skipped production deploys count` in [`lib/domain/domain.test.ts`](lib/domain/domain.test.ts) |
| Bandwidth is billed per GiB | `bandwidthCredits` | `bandwidth is billed per GiB`; reconciled per site and per day against Netlify's billing during the spike |
| Request history never pads days before collection with zeros | `requestHistory` in [`lib/report/build.ts`](lib/report/build.ts) | test of the same name in [`lib/report/build.test.ts`](lib/report/build.test.ts) |
| Each alert goes once, at most one email a day | [`lib/domain/alerts.ts`](lib/domain/alerts.ts), [`lib/server/alerts.ts`](lib/server/alerts.ts) | [`lib/domain/alerts.test.ts`](lib/domain/alerts.test.ts) |
| A stuck pause is told apart from a real one | [`lib/domain/limits.ts`](lib/domain/limits.ts) | [`lib/domain/limits.test.ts`](lib/domain/limits.test.ts) |
| OAuth state must match exactly; auth cookies are HttpOnly and short-lived | [`lib/server/oauth.ts`](lib/server/oauth.ts) | [`lib/server/oauth.test.ts`](lib/server/oauth.test.ts) |

## Verify it yourself

You need [Bun](https://bun.sh).

```sh
git clone https://github.com/Sammy949/runway
cd runway
bun install
bun test             # expect: 115 pass
bun run typecheck
```

To run the whole app you need your own Netlify site with Netlify Database enabled:

```sh
cp .env.example .env        # fill in RUNWAY_TOKEN_KEY; set RUNWAY_AI_PROVIDER=fixture
bun run netlify -- link     # or init, to create a site
bun run netlify -- db migrations apply
bun run netlify -- dev      # http://localhost:8888, sample report at /sample
```

The Netlify CLI runs through `bunx` at a pinned version (`bun run netlify`) because the repo uses TypeScript 7, which
the CLI's own TypeScript tooling can't load.

## Privacy

- Netlify tokens are encrypted with AES-256-GCM before they're stored. The key lives only in the site's environment.
- The session cookie is random; the database stores only its SHA-256.
- Runway only reads from Netlify: GET requests, plus one read-only analytics query per site.
- Alert email addresses are encrypted like tokens. Every email has a one-click unsubscribe.
- Disconnect deletes the team and everything stored for it.
- The model sees pre-computed facts about credits and project names, not tokens, emails or raw logs.

## Honest limits

- **Some of the data comes from undocumented Netlify endpoints**: the same ones the Netlify dashboard uses. They sit
  in one adapter ([`lib/netlify/api.ts`](lib/netlify/api.ts)) with strict parsers, so a shape change fails loudly
  instead of showing wrong numbers. Netlify could change them at any time.
- **Request history starts when you connect.** Netlify's per-site requests reach back 24 hours, so per-project
  request history and the bot-spike check need a few days of Runway's own snapshots. Credits, deploys and bandwidth
  are backfilled 90 days.
- **Compute and AI aren't split by project.** Netlify reports them for the whole team, so Runway shows them as
  team-wide and plans can only cut them team-wide.
- **Unit costs** (15 credits a production deploy, 20 per GB, 2 per 10,000 requests) come from Netlify's billing docs
  and were reconciled against one real team. Other plans may differ.
- **The forecast is a weighted average.** A spike moves it up quickly and a quiet day brings it back down. It doesn't
  know about a launch you have planned.
- **A plan's savings assume the cut works.** "Cut Side Project's requests by 90%" is priced as if blocking the bots
  removes 90% of them. Runway can't check that in advance; the next morning's report shows whether it did.
- **Alert emails use Resend's test sender** until Runway has its own domain, which only delivers to the Resend
  account's own address. Without a key, alerts are written to the function log.
- **The sample team is synthetic,** and labelled "Sample data" on every page.

## What existed before the hackathon

Nothing. The first commit is from 8 December 2026, the first day of week 2. Before building, a spike script
([`spike/`](spike/)) checked which Netlify endpoints a personal access token could reach. Its findings are in the
adapter's comments.

## Built with

Vite, React 19, TypeScript 7, Tailwind CSS 4, shadcn/ui, Recharts, ReUI's stepper, Lucide icons, Netlify Functions
(scheduled and background), Netlify Database, Netlify AI Gateway with Claude Haiku 5.5, Resend for email, and Bun.

## License

MIT. See [LICENSE](LICENSE).
