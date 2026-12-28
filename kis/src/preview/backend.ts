/** מימוש בזיכרון לתצוגה מקדימה בלבד. אין שרת, אין שמירה, ואין שום חיבור אמיתי. */
import { classify, normMerchant } from "../lib/categories";
import { todayIL } from "../lib/dates";
import { demoState } from "../lib/demo";
import { commitPlan, planImport, type InRow, type Planned } from "../lib/import/match";
import { DEFAULT_SETTINGS, EMPTY_STATE, type AppState, type Tx } from "../lib/types";
export class ApiError extends Error { constructor(readonly status: number, message: string, readonly code?: string) { super(message); } }
export const PREVIEW = true;
let n = 0; const id = () => `p${Date.now().toString(36)}${++n}`;
let s: AppState = { ...demoState(todayIL(), id), version: 1 };
type Coll = "accounts" | "transactions" | "snapshots" | "categories" | "rules" | "budgets" | "goals" | "commitments" | "alertStates";
const no = () => { throw new ApiError(403, "לא זמין בתצוגה המקדימה. עובד בגרסה המותקנת"); };
const set = (c: keyof AppState, v: unknown) => { s = { ...s, [c]: v }; };
type Rec = { id: string } & Record<string, unknown>;
function run(method: string, path: string, b: Record<string, unknown>): unknown {
  const now = new Date().toISOString(), [a, c, ...r] = path.split("/"), rid = r.join("/");
  if (path === "auth/status") return { setup: false, needsCode: false, passkey: false, signedIn: true, locked: false, demo: true, name: "דמו", push: null };
  if (path === "auth/logout") { s = { ...demoState(todayIL(), id), version: s.version + 1 }; return { ok: true }; }
  if (path === "settings") { s = { ...s, settings: { ...s.settings, ...b } }; return { ok: true }; }
  if (a === "c") {
    const coll = c as Coll, list = s[coll] as unknown as Rec[];
    if (method === "POST") { const x: Rec = { createdAt: now, ...b, id: (b.id as string) ?? id() }; set(coll, [...list.filter((y) => y.id !== x.id && !(coll === "budgets" && y.categoryId === x.categoryId)), x]); return { id: x.id }; }
    if (method === "PATCH") { set(coll, list.map((x) => (x.id === rid ? { ...x, ...b } : x))); return { ok: true }; }
    set(coll, list.filter((x) => x.id !== rid));
    if (coll === "accounts") { set("transactions", s.transactions.filter((t) => t.accountId !== rid)); set("snapshots", s.snapshots.filter((t) => t.accountId !== rid)); }
    if (coll === "categories") { set("transactions", s.transactions.map((t) => (t.categoryId === rid ? { ...t, categoryId: "other" } : t))); set("rules", s.rules.filter((x) => x.categoryId !== rid)); set("budgets", s.budgets.filter((x) => x.categoryId !== rid)); }
    return { ok: true };
  }
  if (path === "learn") {
    const t = s.transactions.find((x) => x.id === b.txId)!, k = normMerchant(t.merchant), cat = b.categoryId as string;
    set("transactions", s.transactions.map((x) => (x.id === t.id ? { ...x, categoryId: cat, categorySource: "manual" } : b.all && x.categorySource !== "manual" && normMerchant(x.merchant) === k ? { ...x, categoryId: cat, categorySource: "rule" } : x)));
    if (b.all) set("rules", [...s.rules.filter((x) => normMerchant(x.pattern) !== k), { id: id(), pattern: t.merchant, matchType: "exact", categoryId: cat, kind: null, learned: true, createdAt: now }]);
    return { updated: 1 };
  }
  if (path === "rules/apply") { const ac = new Map(s.accounts.map((x) => [x.id, x])); set("transactions", s.transactions.map((t) => { if (t.categorySource === "manual") return t; const k = classify(t.merchant, t.amount, ac.get(t.accountId)?.type ?? "card", s.rules); return k.source === "rule" ? { ...t, categoryId: k.categoryId, kind: k.kind, categorySource: "rule" } : t; })); return { updated: 0 }; }
  if (path === "import") {
    const im = id(), ov = b.overrides as Record<string, Planned["decision"]>, plan = planImport(b.rows as InRow[], s).map((p, i): Planned => (ov[i] ? { ...p, decision: ov[i], matchId: ov[i] === "merge" ? p.matchId : null } : p)), k = commitPlan(plan, s, { importId: im, now, source: "import", id, today: todayIL(), statedTotals: b.statedTotals as never }), up = new Map(k.update.map((t) => [t.id, t]));
    s = { ...s, transactions: [...s.transactions.map((t) => up.get(t.id) ?? t), ...k.insert], snapshots: [...s.snapshots, ...k.snapshots], imports: [...s.imports, { id: im, profile: b.profile as string, fileName: b.fileName as string, rowCount: plan.length, ...k.counts, report: k.report, undo: { merged: k.before }, undoneAt: null, createdAt: now }] };
    return { id: im, counts: k.counts, report: k.report };
  }
  if (a === "import") { const im = s.imports.find((x) => x.id === c)!, old = new Map((im.undo?.merged ?? []).map((t) => [t.id, t])); s = { ...s, transactions: s.transactions.map((t) => old.get(t.id) ?? t).filter((t) => t.importId !== c), snapshots: s.snapshots.filter((x) => x.importId !== c), imports: s.imports.map((x) => (x.id === c ? { ...x, undoneAt: now } : x)) }; return { ok: true }; }
  if (a === "review") { const t = s.transactions.find((x) => x.id === c)!; set("transactions", s.transactions.map((x): Tx => (x.id === c ? { ...x, review: null, matchId: null } : b.action === "same" && x.id === t.matchId ? { ...x, status: "cancelled" } : x))); return { ok: true }; }
  if (path === "export") return { app: "kis", format: 1, ...s };
  if (path === "wipe") { s = { ...EMPTY_STATE, demo: true, settings: DEFAULT_SETTINGS, version: s.version }; return { ok: true }; }
  return no();
}
export async function request<T = unknown>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T; etag: string | null }> {
  if (method === "GET" && path === "state") { const e = `"${s.version}"`; return headers["if-none-match"] === e ? { status: 304, data: null as T, etag: e } : { status: 200, data: s as T, etag: e }; }
  const data = run(method, path, (body ?? {}) as Record<string, unknown>) as T; if (method !== "GET") s = { ...s, version: s.version + 1 };
  return { status: 200, data, etag: null };
}
