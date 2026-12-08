import { getDatabase } from "@netlify/database";
import type { Config } from "@netlify/functions";

// Liveness plus a DB round trip. Reports which tables exist so we can confirm migrations ran.
export default async () => {
  try {
    const { sql } = getDatabase();
    const rows = await sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' ORDER BY table_name`;
    return Response.json({ ok: true, db: true, tables: rows.map((r: any) => r.table_name) });
  } catch (err) {
    return Response.json({ ok: true, db: false, error: (err as Error).message }, { status: 503 });
  }
};

export const config: Config = { path: "/api/health" };
