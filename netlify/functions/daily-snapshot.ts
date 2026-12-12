import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { queueSnapshot } from "../../lib/server/http.ts";

// 05:00 UTC: the report is fresh before the working day in Europe and Africa.
export default async () => {
  const sql = db();
  const origin = process.env.URL; // scheduled functions only run on the published production deploy
  if (!origin) throw new Error("URL is not set");
  const teams = await sql<{ id: string }>`SELECT id FROM teams WHERE is_demo = false AND token_enc IS NOT NULL`;
  for (const t of teams) await queueSnapshot(sql, Number(t.id), origin);
  console.log(`daily-snapshot queued ${teams.length} team(s)`);
};

export const config: Config = { schedule: "0 5 * * *" };
