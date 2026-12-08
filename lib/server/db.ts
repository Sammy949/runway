import { getDatabase } from "@netlify/database";

export type Sql = ReturnType<typeof getDatabase>["sql"];

let cached: Sql | null = null;
export const db = (): Sql => (cached ??= getDatabase().sql);

/** Run fn over items with at most `limit` in flight. Results keep input order. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

export const json = (v: unknown) => JSON.stringify(v);
