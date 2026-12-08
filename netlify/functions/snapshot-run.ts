import type { Config } from "@netlify/functions";
import { verifyInternalSignature } from "../../lib/server/crypto.ts";
import { db } from "../../lib/server/db.ts";
import { runSnapshot } from "../../lib/server/snapshot.ts";

// Background (up to 15 min): the 90-day backfill on first connect doesn't fit a synchronous function.
// Only callable with an HMAC signature derived from RUNWAY_TOKEN_KEY.
export default async (req: Request) => {
  const { teamId } = (await req.json().catch(() => ({}))) as { teamId?: number };
  if (typeof teamId !== "number" || !(await verifyInternalSignature(teamId, req.headers.get("x-runway-sig")))) {
    console.warn("snapshot-run: rejected unsigned call");
    return;
  }
  try {
    const r = await runSnapshot(db(), teamId);
    console.log(`snapshot team=${teamId} ${JSON.stringify(r)}`);
  } catch (e) {
    console.error(`snapshot team=${teamId} failed: ${e instanceof Error ? e.message : e}`);
  }
};

export const config: Config = { background: true }; // served at SNAPSHOT_PATH
