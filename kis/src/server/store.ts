import { DEFAULT_SETTINGS, type AppState, type Settings } from "../lib/types";
import { decrypt, encrypt } from "./crypto";
import type { Q } from "./db";
import { COLLS, colsOf, TABLES, type Coll } from "./schema";

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : new Date(String(v)).toISOString());

export function toDb(userId: string, coll: Coll, k: string, v: unknown): unknown {
  const c = colsOf(coll)[k];
  if (v === null || v === undefined) return null;
  const x = c.type === "json" ? JSON.stringify(v) : v;
  return c.enc ? encrypt(userId, `${TABLES[coll].table}.${c.sql}`, String(x)) : x;
}
export function fromDb(userId: string, coll: Coll, r: Row): Row {
  const out: Row = { id: r.id };
  for (const [k, c] of Object.entries(colsOf(coll))) {
    let v = r[c.sql];
    if (v !== null && v !== undefined && c.enc) v = decrypt(userId, `${TABLES[coll].table}.${c.sql}`, String(v));
    if (v !== null && v !== undefined && c.type === "json") v = JSON.parse(String(v));
    out[k] = v ?? null;
  }
  out.createdAt = iso(r.created_at);
  return out;
}
export async function insert(q: Q, userId: string, coll: Coll, rows: Row[]): Promise<void> {
  const cols = Object.entries(colsOf(coll)), width = cols.length + 3, max = Math.floor(30_000 / width);
  for (let i = 0; i < rows.length; i += max) {
    const chunk = rows.slice(i, i + max), params: unknown[] = [];
    const values = chunk.map((r, j) => { params.push(r.id, userId, r.createdAt ?? new Date().toISOString(), ...cols.map(([k]) => toDb(userId, coll, k, r[k]))); return `(${Array.from({ length: width }, (_, n) => `$${j * width + n + 1}`).join(",")})`; });
    await q.query(`INSERT INTO ${TABLES[coll].table} (id, user_id, created_at, ${cols.map(([, c]) => c.sql).join(", ")}) VALUES ${values.join(",")}`, params);
  }
}
export async function update(q: Q, userId: string, coll: Coll, id: string, patch: Row): Promise<boolean> {
  const cols = colsOf(coll), ks = Object.keys(patch).filter((k) => k in cols);
  if (!ks.length) return true;
  const r = await q.query(`UPDATE ${TABLES[coll].table} SET ${ks.map((k, i) => `${cols[k].sql} = $${i + 3}`).join(", ")} WHERE user_id = $1 AND id = $2 RETURNING id`, [userId, id, ...ks.map((k) => toDb(userId, coll, k, patch[k]))]);
  return r.length > 0;
}
export const remove = async (q: Q, userId: string, coll: Coll, id: string) => (await q.query(`DELETE FROM ${TABLES[coll].table} WHERE user_id = $1 AND id = $2 RETURNING id`, [userId, id])).length > 0;
export async function list(q: Q, userId: string, coll: Coll): Promise<Row[]> {
  return (await q.query<Row>(`SELECT * FROM ${TABLES[coll].table} WHERE user_id = $1 ORDER BY created_at, id`, [userId])).map((r) => fromDb(userId, coll, r));
}
export const bump = (q: Q, userId: string) => q.query("UPDATE users SET version = version + 1 WHERE id = $1", [userId]);
export const audit = (q: Q, userId: string, action: string, detail: string | null = null) => q.query("INSERT INTO audit_log (user_id, action, detail) VALUES ($1, $2, $3)", [userId, action, detail]);

export async function loadState(q: Q, userId: string): Promise<AppState> {
  const [u] = await q.query<{ settings: Partial<Settings>; version: number; is_demo: boolean }>("SELECT settings, version, is_demo FROM users WHERE id = $1", [userId]);
  if (!u) throw new Error("משתמש לא קיים");
  const s: Row = {};
  for (const c of COLLS) s[c] = await list(q, userId, c);
  const conns = await q.query<Row>("SELECT id, provider, status, last_sync_at, last_attempt_at, last_error, detail, created_at FROM connections WHERE user_id = $1", [userId]);
  const toks = await q.query<Row>("SELECT id, account_id, label, last_used_at, created_at FROM ingest_tokens WHERE user_id = $1 ORDER BY created_at", [userId]);
  // פרטי ביטול הייבוא נשארים בשרת, הלקוח צריך רק לדעת שאפשר לבטל
  for (const i of s.imports as Row[]) i.undo = null;
  return {
    ...(s as unknown as AppState), version: Number(u.version), demo: u.is_demo, settings: { ...DEFAULT_SETTINGS, ...u.settings, alerts: { ...DEFAULT_SETTINGS.alerts, ...u.settings.alerts } },
    connections: conns.map((c) => ({ id: c.id, provider: c.provider, status: c.status, lastSyncAt: iso(c.last_sync_at), lastAttemptAt: iso(c.last_attempt_at), lastError: c.last_error, detail: c.detail, createdAt: iso(c.created_at) })) as AppState["connections"],
    ingestTokens: toks.map((t) => ({ id: t.id, accountId: t.account_id, label: t.label, lastUsedAt: iso(t.last_used_at), createdAt: iso(t.created_at) })) as AppState["ingestTokens"],
  };
}
