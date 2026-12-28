import { classify, normMerchant } from "../categories";
import { diffDays, longDay, nextBilling, type Day } from "../dates";
import { formatMoney, sum, type Agorot } from "../money";
import type { Account, AppState, ReconcileReport, Snapshot, Tx, TxSource } from "../types";
import { cardCharges, makeCtx, matchDebits } from "../engine/core";
import { balanceChain, type RawRow } from "./table";

export type Decision = "new" | "duplicate" | "merge" | "review" | "skip";
export interface InRow extends RawRow { accountId: string; externalId?: string | null; time?: string | null }
export interface Planned { row: InRow; decision: Decision; matchId: string | null; reason: string }

export function similarity(a: string, b: string): number {
  const x = normMerchant(a), y = normMerchant(b);
  // "Shufersal שופרסל" מול "שופרסל דיל": משווים גם את החלק העברי לבדו
  const he = (s: string) => s.split(" ").filter((w) => /[א-ת]/.test(w)).join(" ");
  const hx = he(x), hy = he(y);
  return hx && hy && (hx !== x || hy !== y) ? Math.max(sim(x, y), sim(hx, hy)) : sim(x, y);
}
function sim(x: string, y: string): number {
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x))) return 0.9;
  const A = new Set(x.split(" ").filter((w) => w.length > 1)), B = new Set(y.split(" ").filter((w) => w.length > 1));
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  const tok = hit / Math.max(1, Math.min(A.size, B.size));
  const grams = (s: string) => { const g = new Set<string>(), t = s.replace(/ /g, ""); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
  const G = grams(x), H = grams(y); let c = 0;
  for (const g of G) if (H.has(g)) c++;
  return Math.max(tok * 0.8, (2 * c) / Math.max(1, G.size + H.size));
}
const sameInst = (t: Tx, r: InRow) => (t.instNo ?? 0) === (r.instNo ?? 0) && (t.instTotal ?? 0) === (r.instTotal ?? 0);

/**
 * מחליט לגבי כל שורה: חדשה, כפולה, מיזוג עם רישום קיים, או לא בטוח.
 * כל עסקה קיימת יכולה להיתפס פעם אחת בלבד, כך ששתי קניות זהות אמיתיות באותו יום נשמרות.
 */
export function planImport(rows: InRow[], state: AppState): Planned[] {
  const taken = new Set<string>();
  const live = state.transactions.filter((t) => t.status !== "cancelled");
  const plan: (Planned | null)[] = rows.map(() => null);
  const by = (accountId: string) => live.filter((t) => t.accountId === accountId && !taken.has(t.id));

  // 1. זהות ודאית: מזהה חיצוני, או אותו כרטיס, תאריך, סכום, תשלום ובית עסק
  rows.forEach((r, i) => {
    const hit = by(r.accountId).find((t) =>
      (r.externalId && t.externalId === r.externalId) ||
      ((t.importId !== null || t.source === "import" || t.source === "sync" || t.source === "demo") && t.status === "confirmed" && t.amount === r.amount && t.purchaseDate === r.date && sameInst(t, r) && similarity(t.merchant, r.merchant) >= 0.85
        && (!t.reference || !r.reference || t.reference === r.reference) && !(r.externalId && t.externalId && t.source === "sync")));
    if (hit) { taken.add(hit.id); plan[i] = { row: r, decision: "duplicate", matchId: hit.id, reason: "כבר קיימת במערכת" }; }
  });
  // 2. רישום ידני, Apple Pay או ממתין שהעסקה הזו מאמתת
  rows.forEach((r, i) => {
    if (plan[i]) return;
    const open = by(r.accountId).filter((t) => (((t.source === "manual" || t.source === "applepay") && t.importId === null) || t.status !== "confirmed") && (t.amount === 0 || Math.sign(t.amount) === Math.sign(r.amount)) && Math.abs(diffDays(t.purchaseDate, r.date)) <= 5 && (sameInst(t, r) || (!t.instTotal && r.instNo === 1)));
    const same = (t: Tx) => t.amount === r.amount || (r.origAmount !== null && t.origAmount !== null && Math.abs(t.origAmount) === Math.abs(r.origAmount) && !!t.origCurrency && t.origCurrency !== "ILS" && t.origCurrency === r.origCurrency);
    const score = (t: Tx) => similarity(t.merchant, r.merchant) - Math.abs(diffDays(t.purchaseDate, r.date)) * 0.02;
    const cands = open.filter(same).sort((a, b) => score(b) - score(a));
    if (cands[0] && similarity(cands[0].merchant, r.merchant) >= 0.5) {
      taken.add(cands[0].id);
      plan[i] = { row: r, decision: "merge", matchId: cands[0].id, reason: cands[0].source === "applepay" ? "מאמתת תשלום Apple Pay" : cands[0].source === "manual" ? "תואמת לרישום ידני" : "מאשרת עסקה ממתינה" };
      return;
    }
    if (cands[0]) { taken.add(cands[0].id); plan[i] = { row: r, decision: "review", matchId: cands[0].id, reason: `אותו סכום כמו "${cands[0].merchant}", אבל שם העסק שונה` }; return; }
    const near = open.filter((t) => !same(t) && similarity(t.merchant, r.merchant) >= 0.8 && Math.abs(diffDays(t.purchaseDate, r.date)) <= 1).sort((a, b) => Math.abs(a.amount - r.amount) - Math.abs(b.amount - r.amount))[0];
    if (near && Math.abs(near.amount - r.amount) * 4 <= Math.abs(near.amount)) { taken.add(near.id); plan[i] = { row: r, decision: "review", matchId: near.id, reason: `אותו עסק, סכום שונה (${formatMoney(Math.abs(near.amount))} ברישום הקיים)` }; }
  });
  // 3. עסקה כמעט זהה שכבר יובאה, בהפרש תאריך קל
  rows.forEach((r, i) => {
    if (plan[i]) return;
    const near = by(r.accountId).find((t) => t.status === "confirmed" && t.amount === r.amount && sameInst(t, r) && t.purchaseDate !== r.date && Math.abs(diffDays(t.purchaseDate, r.date)) <= 2 && similarity(t.merchant, r.merchant) >= 0.85);
    if (near) { taken.add(near.id); plan[i] = { row: r, decision: "review", matchId: near.id, reason: `דומה מאוד לעסקה מ-${longDay(near.purchaseDate)}` }; }
    else plan[i] = { row: r, decision: "new", matchId: null, reason: "" };
  });
  return plan as Planned[];
}

export function rowToTx(r: InRow, account: Account, state: AppState, o: { id: string; now: string; importId: string | null; source: TxSource; review?: string | null; matchId?: string | null }): Tx {
  const c = classify(r.merchant, r.amount, account.type, state.rules);
  const est = account.type === "card" && !r.billingDate;
  return {
    id: o.id, accountId: r.accountId, kind: c.kind, status: r.cancelled ? "cancelled" : r.pending ? "pending" : "confirmed", amount: r.amount, origAmount: r.origAmount, origCurrency: r.origCurrency,
    purchaseDate: r.date, postingDate: r.postingDate, billingDate: r.billingDate ?? (est && account.billingDay ? nextBilling(r.date, account.billingDay) : null), billingEstimated: est, time: r.time ?? null,
    merchant: r.merchant, note: r.note, categoryId: c.categoryId, categorySource: c.source, instNo: r.instNo, instTotal: r.instTotal, source: o.source, externalId: r.externalId ?? null, reference: r.reference,
    importId: o.importId, fixed: null, review: o.review ?? null, matchId: o.matchId ?? null, createdAt: o.now,
  };
}

export interface CommitResult { insert: Tx[]; update: Tx[]; before: Tx[]; snapshots: Snapshot[]; counts: { added: number; merged: number; duplicates: number; flagged: number }; report: ReconcileReport }
/** מיישם את התוכנית. עסקה לא בטוחה נכנסת ומסומנת לבדיקה, ולא נזרקת. */
export function commitPlan(plan: Planned[], state: AppState, o: { importId: string; now: string; source: TxSource; id: () => string; today: Day; statedTotals?: { billingDate: Day | null; last4: string | null; amount: Agorot }[] }): CommitResult {
  const accounts = new Map(state.accounts.map((a) => [a.id, a])), txs = new Map(state.transactions.map((t) => [t.id, t]));
  const insert: Tx[] = [], update: Tx[] = [], before: Tx[] = [], counts = { added: 0, merged: 0, duplicates: 0, flagged: 0 };
  for (const p of plan) {
    const acc = accounts.get(p.row.accountId);
    if (!acc) throw new Error("חשבון לא קיים");
    if (p.decision === "duplicate" || p.decision === "skip") { counts.duplicates++; continue; }
    const old = p.matchId ? txs.get(p.matchId) : undefined;
    if (p.decision === "merge" && old) {
      const fresh = rowToTx(p.row, acc, state, { id: old.id, now: o.now, importId: o.importId, source: o.source });
      const keep = old.categorySource === "manual";
      before.push(old);
      update.push({ ...fresh, createdAt: old.createdAt, source: old.source, time: old.time ?? fresh.time, note: old.note ?? fresh.note, fixed: old.fixed, categoryId: keep ? old.categoryId : fresh.categoryId, categorySource: keep ? "manual" : fresh.categorySource, kind: keep ? old.kind : fresh.kind });
      counts.merged++;
      continue;
    }
    const flag = p.decision === "review" && old;
    insert.push(rowToTx(p.row, acc, state, { id: o.id(), now: o.now, importId: o.importId, source: o.source, review: flag ? p.reason : null, matchId: flag ? old.id : null }));
    counts.added++; if (flag) counts.flagged++;
  }

  const snapshots: Snapshot[] = [], lines: ReconcileReport["lines"] = [];
  const bankIds = [...new Set(plan.map((p) => p.row.accountId))].filter((id) => accounts.get(id)?.type === "bank");
  for (const id of bankIds) {
    const rows = plan.filter((p) => p.row.accountId === id).map((p) => p.row), ch = balanceChain(rows);
    if (!ch.closing) { lines.push({ level: "info", text: "אין עמודת יתרה בקובץ, ולכן אי אפשר לאמת שלמות." }); continue; }
    snapshots.push({ id: o.id(), accountId: id, date: ch.closing.date, amount: ch.closing.amount, source: o.source, importId: o.importId, createdAt: o.now });
    if (!ch.gaps.length) lines.push({ level: "ok", text: `היתרה הרצה מתאימה בכל ${ch.checked} השורות. לא חסרות תנועות בקובץ.` });
    for (const g of ch.gaps.slice(0, 10)) lines.push({ level: "warn", text: `חסרה תנועה של ${formatMoney(g.diff, { sign: true })} בין ${longDay(g.after.date)} ל-${longDay(g.before.date)}.` });
    const prev = state.snapshots.filter((s) => s.accountId === id && s.date < ch.opening!.date).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (prev) {
      const mid = sum(state.transactions.filter((t) => t.accountId === id && t.status === "confirmed" && (t.postingDate ?? t.purchaseDate) > prev.date && (t.postingDate ?? t.purchaseDate) < ch.opening!.date).map((t) => t.amount));
      const diff = ch.opening!.amount - (prev.amount + mid);
      if (diff !== 0) lines.push({ level: "warn", text: `יש פער של ${formatMoney(diff, { sign: true })} בין היתרה הקודמת (${longDay(prev.date)}) לפתיחת הקובץ (${longDay(ch.opening!.date)}). כנראה חסר דף חשבון לתקופה הזו.` });
      else lines.push({ level: "ok", text: "היתרה ממשיכה ברצף מהייבוא הקודם." });
    }
  }
  for (const t of o.statedTotals ?? []) {
    if (!t.billingDate) continue;
    const got = -sum(plan.filter((p) => p.row.billingDate === t.billingDate && (!t.last4 || p.row.last4 === t.last4)).map((p) => p.row.amount));
    const same = got === t.amount;
    lines.push(same ? { level: "ok", text: `סכום השורות לחיוב ${longDay(t.billingDate)} זהה לסכום שבקובץ: ${formatMoney(got)}.` } : { level: "warn", text: `לחיוב ${longDay(t.billingDate)} רשום בקובץ ${formatMoney(t.amount)}, אבל השורות מסתכמות ב-${formatMoney(got)}. הפרש: ${formatMoney(t.amount - got, { sign: true })}.` });
  }
  // התאמה בין החיוב המרוכז בבנק לפירוט הכרטיסים אחרי הייבוא
  const upd = new Map(update.map((t) => [t.id, t]));
  const next: AppState = { ...state, snapshots: [...state.snapshots, ...snapshots], transactions: [...state.transactions.map((t) => upd.get(t.id) ?? t), ...insert] };
  const ctx = makeCtx(next, o.today), touched = new Set(plan.map((p) => accounts.get(p.row.accountId)!.institution));
  for (const m of matchDebits(ctx, cardCharges(ctx)).filter((m) => touched.has(m.issuer) || bankIds.length).slice(-4)) {
    const n = m.issuer === "cal" ? "כאל" : m.issuer === "max" ? "MAX" : "אשראי";
    if (m.diff === 0) lines.push({ level: "ok", text: `חיוב ${n} מ-${longDay(m.date)} (${formatMoney(m.debit)}) תואם לפירוט עד האגורה.` });
    else if (m.itemized === 0) lines.push({ level: "info", text: `לחיוב ${n} מ-${longDay(m.date)} (${formatMoney(m.debit)}) עוד אין פירוט. הוא נספר כ"אשראי ללא פירוט".` });
    else lines.push({ level: "warn", text: `חיוב ${n} מ-${longDay(m.date)}: בבנק ${formatMoney(m.debit)}, בפירוט ${formatMoney(m.itemized)}. ${m.diff > 0 ? "חסרות עסקאות בפירוט" : "הפירוט גבוה מהחיוב"}: ${formatMoney(Math.abs(m.diff))}.` });
  }
  return { insert, update, before, snapshots, counts, report: { lines } };
}

/** חודשי חיוב שבהם ירד חיוב מרוכז אבל לא יובא פירוט כרטיס. */
export function missingStatements(state: AppState, today: Day) {
  const ctx = makeCtx(state, today);
  return matchDebits(ctx).filter((m) => m.diff > 0);
}
