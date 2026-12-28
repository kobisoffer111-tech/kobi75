import { cardIssuer } from "../../lib/categories";
import { addDays, isDay, type Day } from "../../lib/dates";
import { parseMoney } from "../../lib/money";
import type { InRow } from "../../lib/import/match";
import type { AccountType, ConnectionInfo, Institution } from "../../lib/types";

/**
 * Financy (Open Finance): נותן שירות מידע פיננסי בפיקוח, גישה לקריאה בלבד דרך בנקאות פתוחה.
 * נקודות הקצה והשדות נלקחו מהלקוח הרשמי שהחברה מפרסמת (npm: financy 0.4.5) ומהתיעוד הציבורי.
 * הקוד קורא נתונים בלבד. אין בו שום קריאה ליצירת תשלום.
 */
export interface FinancyCreds { clientId: string; clientSecret: string; userId: string }
export interface FinancyUrls { auth: string; api: string }
export const FINANCY_URLS: FinancyUrls = { auth: "https://api.open-finance.ai/oauth/token", api: "https://api.open-finance.ai/v2" };
type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" ? (v as J) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
export class SyncError extends Error { constructor(m: string, readonly code: "auth" | "plan" | "network" | "api") { super(m); } }

async function call(url: string, init: RequestInit): Promise<J | unknown[]> {
  let r: Response;
  try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(25_000), redirect: "error" }); } catch { throw new SyncError("אין חיבור לשרת של Financy", "network"); }
  if (r.status === 401) throw new SyncError("פרטי ה-API של Financy נדחו", "auth");
  if (r.status === 403) throw new SyncError("התוכנית הנוכחית ב-Financy לא כוללת גישת API", "plan");
  if (r.status === 429) throw new SyncError("חריגה ממכסת הבקשות של Financy. הסנכרון ינוסה שוב מאוחר יותר", "api");
  if (!r.ok) throw new SyncError(`השרת של Financy החזיר שגיאה ${r.status}`, "api");
  try { return (await r.json()) as J; } catch { throw new SyncError("תשובה לא תקינה מ-Financy", "api"); }
}
export async function getToken(c: FinancyCreds, u = FINANCY_URLS): Promise<string> {
  const b = obj(await call(u.auth, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(c) }));
  const t = str(b.accessToken);
  if (!t) throw new SyncError("לא התקבל אסימון גישה מ-Financy", "auth");
  return t;
}
/** קורא את כל העמודים. אם עמוד אחד נכשל כל הקריאה נכשלת, כדי לא להחליף נתונים בתמונה חלקית. */
async function all(token: string, path: string, query: Record<string, string>, u: FinancyUrls): Promise<J[]> {
  const out: J[] = []; let next: string | null = null;
  for (let page = 0; page < 200; page++) {
    const url = new URL(u.api + path);
    for (const [k, v] of Object.entries({ ...query, ...(next ? { nextPage: next } : {}) })) url.searchParams.set(k, v);
    const b = await call(url.toString(), { headers: { authorization: `Bearer ${token}` } });
    if (Array.isArray(b)) return b.map(obj);
    if (!Array.isArray(b.items)) throw new SyncError("מבנה התשובה מ-Financy השתנה (חסר items)", "api");
    out.push(...b.items.map(obj));
    next = str(b.nextPage);
    if (!next) return out;
  }
  throw new SyncError("יותר מדי עמודים בתשובה", "api");
}

export const institutionOf = (p: string | null): Institution => (!p ? "other" : /mizrahi|tefahot/i.test(p) ? "mizrahi" : /(^|[^a-z])cal([^a-z]|$)|visa/i.test(p) ? "cal" : /(^|[^a-z])max([^a-z]|$)|leumi-?card/i.test(p) ? "max" : "other");
export interface RemoteAccount { externalId: string; type: AccountType; institution: Institution; name: string; last4: string | null; balance: number | null; raw: string }
export function mapAccount(a: J): RemoteAccount | null {
  const id = str(a.id), t = String(a.accountType ?? "").toUpperCase();
  if (!id) return null;
  const type: AccountType | null = t === "CHECKING" ? "bank" : t === "CARD" ? "card" : t === "SAVINGS" ? "savings" : null;
  if (!type) return null; // הלוואות וניירות ערך לא נכנסים ליתרת העו"ש
  const bs = Array.isArray(a.balances) ? a.balances.map(obj) : [];
  const b = bs.find((x) => x.balanceType === "closingBooked") ?? bs[0];
  const ba = obj(b?.balanceAmount), cur = str(ba.currency);
  const num = str(a.accountNumber) ?? str(a.maskedPan) ?? "";
  return { externalId: id, type, institution: institutionOf(str(a.providerId)), name: str(a.product) ?? str(a.name) ?? "חשבון", last4: /(\d{4})\D*$/.exec(num)?.[1] ?? null, balance: cur && cur !== "ILS" ? null : parseMoney(ba.amount), raw: t };
}
const dayAt = (v: unknown): Day | null => { const s = String(v ?? "").slice(0, 10); return isDay(s) ? s : null; };
export function mapTx(t: J, type: AccountType): (Omit<InRow, "accountId"> & { rawAmount: number }) | { error: string } {
  const id = str(t.id), am = obj(t.amount), ch = obj(am.chargedAmount), or = obj(am.originalAmount), d = obj(t.date), inst = obj(t.installments);
  const charged = parseMoney(ch.amount), orig = parseMoney(or.amount), cc = str(ch.currency) ?? "ILS", oc = str(or.currency);
  const date = dayAt(d.transactionDate) ?? dayAt(d.bookingDate) ?? dayAt(d.valueDate);
  if (!id || !date) return { error: "חסר מזהה או תאריך" };
  const amount = charged !== null && cc === "ILS" ? charged : orig !== null && oc === "ILS" ? orig : null;
  if (amount === null) return { error: `אין סכום בשקלים (${cc})` };
  if (amount === 0) return { error: "סכום אפס" };
  const no = Number(inst.number), total = Number(inst.total), okI = Number.isInteger(no) && Number.isInteger(total) && no >= 1 && total >= 2 && no <= total && total <= 120;
  const status = String(t.status ?? "").toUpperCase();
  return {
    line: 0, sheet: "", date, postingDate: type === "bank" ? dayAt(d.bookingDate) ?? date : dayAt(d.bookingDate), billingDate: type === "card" ? dayAt(d.valueDate) : null,
    merchant: (str(t.merchantName) ?? str(obj(t.description).description) ?? str(t.description) ?? "ללא תיאור").slice(0, 200), amount, rawAmount: amount, balance: null,
    origAmount: orig === null ? null : Math.abs(orig), origCurrency: oc && /^[A-Z]{3}$/.test(oc) ? oc : null, last4: null, reference: null, note: null, instNo: okI ? no : null, instTotal: okI ? total : null,
    pending: status !== "" && status !== "BOOKED", cancelled: false, externalId: id,
  };
}
/**
 * התיעוד הציבורי לא מגדיר את סימן הסכום, ולכן הכיוון נקבע מהנתונים ולא בניחוש:
 * בכרטיס רוב השורות הן קניות. בעו"ש נשענים על חיובי אשראי ומשכורות מזוהים. בלי ראיה: שלילי = יוצא (תקן ברלין).
 */
export function signFactor(rows: { rawAmount: number; merchant: string }[], type: AccountType): { factor: 1 | -1; evidence: "data" | "default" } {
  if (type === "card") { const pos = rows.filter((r) => r.rawAmount > 0).length; return rows.length >= 3 ? { factor: pos * 2 > rows.length ? -1 : 1, evidence: "data" } : { factor: pos * 2 > rows.length ? -1 : 1, evidence: "default" }; }
  let v = 0;
  for (const r of rows) { if (cardIssuer(r.merchant)) v += r.rawAmount < 0 ? 1 : -1; if (/משכורת|שכר עבודה/.test(r.merchant)) v += r.rawAmount > 0 ? 1 : -1; }
  return v === 0 ? { factor: 1, evidence: "default" } : { factor: v > 0 ? 1 : -1, evidence: "data" };
}

export interface FetchResult { accounts: { remote: RemoteAccount; rows: Omit<InRow, "accountId">[]; sign: "data" | "default" }[]; detail: ConnectionInfo["detail"]; skipped: string[] }
export async function fetchAll(creds: FinancyCreds, from: Day, today: Day, u = FINANCY_URLS): Promise<FetchResult> {
  const token = await getToken(creds, u);
  const conns = await all(token, "/connections", {}, u), accs = await all(token, "/data/accounts", {}, u);
  const skipped: string[] = [], accounts: FetchResult["accounts"] = [];
  for (const a of accs) {
    const remote = mapAccount(a);
    if (!remote) { skipped.push(`חשבון מסוג ${String(a.accountType ?? "לא ידוע")} לא נתמך`); continue; }
    const raw = await all(token, "/data/transactions", { accountId: remote.externalId, dateFrom: from, dateTo: addDays(today, 1), limit: "100" }, u);
    const mapped = raw.filter((t) => t.isDuplicate !== true).map((t) => mapTx(t, remote.type));
    const good = mapped.filter((m): m is Exclude<typeof m, { error: string }> => !("error" in m));
    mapped.forEach((m) => { if ("error" in m) skipped.push(m.error); });
    const s = signFactor(good, remote.type);
    accounts.push({ remote, sign: s.evidence, rows: good.map(({ rawAmount, ...r }) => ({ ...r, amount: rawAmount * s.factor })) });
  }
  return { accounts, skipped, detail: conns.map((c) => ({ provider: str(c.providerId) ?? "ממתין", status: str(c.status) ?? "", dataThrough: dayAt(c.lastFetchedDataDate), consentExpires: dayAt(c.expiryDate) })) };
}
