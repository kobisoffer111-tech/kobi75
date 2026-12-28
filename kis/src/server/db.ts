import type { Pool as PgPool } from "pg";
import { schemaSql } from "./schema";

export interface Q { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> }
export interface Db extends Q {
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
  /** כל גישה לנתוני משתמש עוברת כאן: תפקיד מוגבל + RLS */
  asUser<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
const scope = async (q: Q, userId: string) => { await q.query("SELECT set_config('app.user_id', $1, true)", [userId]); await q.query("SET LOCAL ROLE kis_app"); };

async function openPg(url: string): Promise<Db> {
  const { Pool, types } = (await import("pg")).default;
  types.setTypeParser(20, (v: string) => Number(v)); // bigint: סכומים מוגבלים בוולידציה לטווח בטוח
  types.setTypeParser(1082, (v: string) => v);
  const local = /@(localhost|127\.0\.0\.1|db|postgres)[:/]|host=\//.test(url);
  const pool: PgPool = new Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 5), idleTimeoutMillis: 10_000, ssl: local ? undefined : { rejectUnauthorized: process.env.DB_SSL_INSECURE !== "1", ca: process.env.DB_CA_CERT || undefined } });
  const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Q => ({ query: async <T,>(s: string, p?: unknown[]) => (await c.query(s, p)).rows as T[] });
  const db: Db = {
    ...wrap(pool as never),
    async tx(fn) { const c = await pool.connect(); try { await c.query("BEGIN"); const r = await fn(wrap(c as never)); await c.query("COMMIT"); return r; } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); } },
    asUser: (u, fn) => db.tx(async (q) => { await scope(q, u); return fn(q); }),
    close: () => pool.end(),
  };
  return db;
}
async function openLite(dir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) { const { mkdirSync } = await import("node:fs"); mkdirSync(dir, { recursive: true }); }
  const parsers = { 20: (v: string) => Number(v), 1082: (v: string) => v };
  const lite = new PGlite(dir);
  await lite.waitReady;
  const wrap = (c: { query: (s: string, p?: unknown[], o?: object) => Promise<{ rows: unknown[] }> }): Q => ({ query: async <T,>(s: string, p?: unknown[]) => (await c.query(s, p, { parsers })).rows as T[] });
  const db: Db = { ...wrap(lite as never), tx: (fn) => lite.transaction((t) => fn(wrap(t as never))) as never, asUser: (u, fn) => db.tx(async (q) => { await scope(q, u); return fn(q); }), close: () => lite.close() };
  return db;
}
export async function migrate(db: Db): Promise<void> {
  // ב-PGlite ו-pg כאחד, הצהרות מרובות דורשות הרצה אחת-אחת
  for (const s of splitSql(schemaSql())) await db.query(s);
}
export function splitSql(sql: string): string[] { return sql.split(/;\n/).map((s) => s.replace(/;$/, "").trim()).filter(Boolean); }

const g = globalThis as unknown as { __kisDb?: Promise<Db> };
export function getDb(): Promise<Db> {
  return (g.__kisDb ??= (async () => {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.VERCEL) throw new Error("חסר DATABASE_URL. סביבת serverless לא שומרת קבצים.");
    const db = url ? await openPg(url) : await openLite(process.env.KIS_DATA_DIR ?? ".data/db");
    if (!url || process.env.KIS_AUTO_MIGRATE === "1") await migrate(db);
    return db;
  })().catch((e) => { g.__kisDb = undefined; throw e; }));
}
export const memoryDb = async (): Promise<Db> => { const db = process.env.TEST_DATABASE_URL ? await openPg(process.env.TEST_DATABASE_URL) : await openLite(); await migrate(db); return db; };
