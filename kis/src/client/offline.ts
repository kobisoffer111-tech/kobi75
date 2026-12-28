import type { AppState, Tx } from "../lib/types";
/**
 * עותק לא מקוון ב-IndexedDB, מוצפן במפתח AES-GCM שלא ניתן לייצוא מהדפדפן.
 * שום נתון פיננסי לא נשמר ב-localStorage או במטמון של ה-service worker.
 */
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("kis", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function op<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> { const db = await open(); try { return await new Promise<T>((ok, no) => { const r = fn(db.transaction("kv", mode).objectStore("kv")); r.onsuccess = () => ok(r.result as T); r.onerror = () => no(r.error); }); } finally { db.close(); } }
async function key(): Promise<CryptoKey> {
  const k = await op<CryptoKey | undefined>("readonly", (s) => s.get("key")); if (k) return k;
  const n = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); await op("readwrite", (s) => s.put(n, "key")); return n;
}
async function put(name: string, v: unknown) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(JSON.stringify(v))); await op("readwrite", (s) => s.put({ iv, ct }, name)); }
async function get<T>(name: string): Promise<T | null> { const v = await op<{ iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer } | undefined>("readonly", (s) => s.get(name)); if (!v) return null; try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: v.iv }, await key(), v.ct))) as T; } catch { return null; } }
const safe = <A extends unknown[], R>(fn: (...a: A) => Promise<R>, fallback: R) => async (...a: A): Promise<R> => { try { return await fn(...a); } catch { return fallback; } };

export interface Cached { state: AppState; savedAt: string }
export const saveSnapshot = safe(async (state: AppState) => put("state", { state, savedAt: new Date().toISOString() } satisfies Cached), undefined);
export const loadSnapshot = safe(() => get<Cached>("state"), null);
export const touch = safe(async () => op<void>("readwrite", (s) => s.put(Date.now(), "active")), undefined);
export const lastActive = safe(async () => (await op<number | undefined>("readonly", (s) => s.get("active"))) ?? 0, 0);
export const loadQueue = safe(async () => (await get<Tx[]>("queue")) ?? [], [] as Tx[]);
export const saveQueue = (q: Tx[]) => put("queue", q);
export const clearOffline = safe(() => new Promise<void>((ok) => { const r = indexedDB.deleteDatabase("kis"); r.onsuccess = r.onerror = r.onblocked = () => ok(); }), undefined);
