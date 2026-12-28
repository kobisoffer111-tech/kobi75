import { cardIssuer, categoryMap, normMerchant, UNITEMIZED } from "../categories";
import { addDays, addMonths, addMonthsYm, dayInMonth, dayOf, diffDays, monthEnd, monthOf, nextBilling, type Day } from "../dates";
import { floorDiv, mulBps, pct, sum, type Agorot } from "../money";
import type { Account, AppState, Commitment, Institution, Tx } from "../types";

/* ───────────────────────── שלוש תמונות חשבונאיות נפרדות ─────────────────────────
 * הוצאות (מה קניתי):        עסקאות כרטיס + חיובים ישירים בבנק + עמלות − זיכויים. בלי החיוב המרוכז.
 * תזרים (מה זז בבנק):       רק תנועות חשבון הבנק, כולל החיוב המרוכז.
 * התחייבויות (מה עוד ירד):  עסקאות כרטיס שטרם חויבו בבנק + תשלומים עתידיים.
 * ─────────────────────────────────────────────────────────────────────────── */

export const isLive = (t: Tx) => t.status !== "cancelled";
export const bankDate = (t: Tx): Day => t.postingDate ?? t.purchaseDate;

export interface Ctx {
  state: AppState; today: Day;
  accounts: Map<string, Account>;
  live: Tx[];
}
export function makeCtx(state: AppState, today: Day): Ctx {
  return { state, today, accounts: new Map(state.accounts.map((a) => [a.id, a])), live: state.transactions.filter(isLive) };
}

/* ───────── חיובי אשראי ───────── */

export function billingDateOf(t: Tx, card: Account | undefined): Day | null {
  if (t.billingDate) return t.billingDate;
  if (!card?.billingDay) return null;
  return nextBilling(t.purchaseDate, card.billingDay);
}

export interface VirtualInstallment { key: string; tx: Tx; no: number; total: number; date: Day; amount: Agorot; accountId: string; merchant: string }

/** תשלומים עתידיים שעוד לא הופיעו בדף פירוט, נגזרים מהתשלום האחרון שנראה. */
export function futureInstallments(ctx: Ctx): VirtualInstallment[] {
  const groups = new Map<string, Tx[]>();
  for (const t of ctx.live) {
    if (!t.instTotal || t.instTotal < 2 || !t.instNo || t.kind !== "expense") continue;
    const k = [t.accountId, normMerchant(t.merchant), t.purchaseDate, t.instTotal, t.origAmount ?? ""].join("|");
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
  }
  const out: VirtualInstallment[] = [];
  for (const [key, list] of groups) {
    // שתי קניות זהות באותו יום: כל מספר תשלום יופיע פעמיים, ולכן מספר הסדרות הוא הכפילות המרבית
    const byNo = new Map<number, Tx[]>();
    for (const t of list) (byNo.get(t.instNo!) ?? byNo.set(t.instNo!, []).get(t.instNo!)!).push(t);
    const maxNo = Math.max(...byNo.keys());
    for (const last of byNo.get(maxNo)!) {
      const d = billingDateOf(last, ctx.accounts.get(last.accountId));
      if (!d) continue;
      const anchor = ctx.accounts.get(last.accountId)?.billingDay ?? dayOf(d);
      for (let no = maxNo + 1; no <= last.instTotal!; no++)
        out.push({ key: `${key}|${last.id}|${no}`, tx: last, no, total: last.instTotal!, date: addMonths(d, no - maxNo, anchor), amount: last.amount, accountId: last.accountId, merchant: last.merchant });
    }
  }
  return out;
}

export interface Debit { tx: Tx; issuer: Institution; date: Day; amount: Agorot }
export function cardDebits(ctx: Ctx): Debit[] {
  return ctx.live.filter((t) => t.kind === "card_debit" && t.status === "confirmed")
    .map((t) => ({ tx: t, issuer: cardIssuer(t.merchant) ?? "other", date: bankDate(t), amount: t.amount }));
}
const inDebitWindow = (billing: Day, debit: Day) => { const n = diffDays(debit, billing); return n >= -2 && n <= 6; };

/** התאריך האחרון שעד אליו יש לנו מידע מהבנק */
export function bankDataThrough(ctx: Ctx): Day | null {
  let d: Day | null = null;
  for (const s of ctx.state.snapshots) if (ctx.accounts.get(s.accountId)?.type === "bank" && (!d || s.date > d)) d = s.date;
  for (const t of ctx.live) if (ctx.accounts.get(t.accountId)?.type === "bank" && t.source !== "manual" && t.status === "confirmed" && (!d || bankDate(t) > d)) d = bankDate(t);
  return d;
}

export interface CardCharge { accountId: string; date: Day; amount: Agorot; settled: boolean; estimated: boolean; count: number; installments: Agorot; txIds: string[] }

/** כל חיוב חודשי לכל כרטיס: כמה, מתי, והאם כבר ירד בפועל מהבנק. */
export function cardCharges(ctx: Ctx): CardCharge[] {
  const debits = cardDebits(ctx);
  const through = bankDataThrough(ctx);
  const m = new Map<string, CardCharge>();
  const add = (accountId: string, date: Day, amount: Agorot, est: boolean, inst: boolean, id?: string) => {
    const k = `${accountId}|${date}`;
    const c = m.get(k) ?? { accountId, date, amount: 0, settled: false, estimated: false, count: 0, installments: 0, txIds: [] };
    c.amount += amount; c.count++; c.estimated ||= est;
    if (inst) c.installments += amount;
    if (id) c.txIds.push(id);
    m.set(k, c);
  };
  for (const t of ctx.live) {
    const card = ctx.accounts.get(t.accountId);
    if (card?.type !== "card" || t.kind === "transfer" || t.kind === "card_debit") continue;
    const d = billingDateOf(t, card);
    if (d) add(card.id, d, t.amount, t.billingEstimated || !t.billingDate, !!t.instTotal && t.instTotal > 1, t.id);
    else add(card.id, addDays(ctx.today, 30), t.amount, true, false, t.id); // אין יום חיוב מוגדר: מתייחסים כהתחייבות פתוחה
  }
  for (const v of futureInstallments(ctx)) add(v.accountId, v.date, v.amount, true, true);
  for (const c of m.values()) {
    const issuer = ctx.accounts.get(c.accountId)!.institution;
    c.settled = debits.some((d) => d.issuer === issuer && inDebitWindow(c.date, d.date))
      || (through ? diffDays(through, c.date) > 6 : diffDays(ctx.today, c.date) > 6);
  }
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export interface DebitMatch { issuer: Institution; date: Day; debit: Agorot; itemized: Agorot; diff: Agorot; txIds: string[] }
/** משווה כל חיוב מרוכז בבנק לסכום העסקאות המפורטות של אותה חברת אשראי. */
export function matchDebits(ctx: Ctx, charges = cardCharges(ctx)): DebitMatch[] {
  const out: DebitMatch[] = [];
  const debits = cardDebits(ctx).sort((a, b) => (a.date < b.date ? -1 : 1));
  const used = new Set<string>();
  for (const d of debits) {
    if (used.has(d.tx.id)) continue;
    // כמה חיובים של אותה חברה בסמיכות (כרטיס לכל שורה) נבדקים יחד
    const grp = debits.filter((x) => !used.has(x.tx.id) && x.issuer === d.issuer && diffDays(x.date, d.date) <= 6 && diffDays(x.date, d.date) >= 0);
    grp.forEach((x) => used.add(x.tx.id));
    const last = grp[grp.length - 1].date;
    const cs = charges.filter((c) => ctx.accounts.get(c.accountId)?.institution === d.issuer && (inDebitWindow(c.date, d.date) || inDebitWindow(c.date, last)));
    const debit = -sum(grp.map((x) => x.amount));
    const itemized = -sum(cs.map((c) => c.amount));
    out.push({ issuer: d.issuer, date: d.date, debit, itemized, diff: debit - itemized, txIds: grp.map((x) => x.tx.id) });
  }
  return out;
}

/* ───────── תמונת הוצאות ───────── */

export interface SpendRow {
  id: string; txId: string | null; accountId: string; date: Day; amount: Agorot; // חיובי = הוצאה, שלילי = זיכוי
  categoryId: string; merchant: string; fixed: boolean; estimated: boolean;
}

const FIXED_BUILTIN = new Set(["housing", "bills", "insurance", "loans", "subscriptions"]);

export function spendRows(ctx: Ctx, charges?: CardCharge[]): SpendRow[] {
  const cats = categoryMap(ctx.state.categories);
  const isFixedCat = (id: string): boolean => { const c = cats.get(id); return !!c && (c.fixed || (c.parentId ? FIXED_BUILTIN.has(c.parentId) : false)); };
  const out: SpendRow[] = [];
  for (const t of ctx.live) {
    const a = ctx.accounts.get(t.accountId);
    if (!a || a.type === "savings") continue;
    const cashOk = ctx.state.settings.countCashAsSpending;
    if (t.kind === "cash" && !cashOk) continue;
    if (a.type === "cash" && cashOk) continue; // המשיכה כבר נספרה, הקנייה במזומן מוצגת בלבד
    if (t.kind !== "expense" && t.kind !== "refund" && t.kind !== "fee" && t.kind !== "cash") continue;
    const inst = !!t.instTotal && t.instTotal > 1;
    const date = inst ? billingDateOf(t, a) ?? t.purchaseDate : t.purchaseDate;
    const categoryId = t.categoryId && cats.has(t.categoryId) ? t.categoryId : "other";
    out.push({ id: t.id, txId: t.id, accountId: t.accountId, date, amount: t.amount === 0 ? 0 : -t.amount, categoryId, merchant: t.merchant, fixed: t.fixed ?? isFixedCat(categoryId), estimated: t.status !== "confirmed" });
  }
  // חיוב אשראי בבנק שאין לו פירוט מלא: ההפרש נספר כהוצאה כדי שלא ייעלם כסף
  for (const m of matchDebits(ctx, charges)) if (m.diff > 0) {
    const tx = ctx.state.transactions.find((t) => t.id === m.txIds[0])!;
    out.push({ id: `unitemized:${tx.id}`, txId: tx.id, accountId: tx.accountId, date: m.date, amount: m.diff, categoryId: UNITEMIZED.id, merchant: tx.merchant, fixed: false, estimated: true });
  }
  return out;
}

export interface Filter { from?: Day; to?: Day; accountId?: string; institution?: Institution; categoryId?: string; merchant?: string }
export function matchesFilter(ctx: Ctx, f: Filter, r: { date: Day; accountId: string; categoryId: string; merchant: string }): boolean {
  if (f.from && r.date < f.from) return false;
  if (f.to && r.date > f.to) return false;
  if (f.accountId && r.accountId !== f.accountId) return false;
  if (f.institution && ctx.accounts.get(r.accountId)?.institution !== f.institution) return false;
  if (f.categoryId && r.categoryId !== f.categoryId && categoryMap(ctx.state.categories).get(r.categoryId)?.parentId !== f.categoryId) return false;
  if (f.merchant && !normMerchant(r.merchant).includes(normMerchant(f.merchant))) return false;
  return true;
}
export const totalSpend = (rows: SpendRow[]) => sum(rows.map((r) => r.amount));

export function incomeTx(ctx: Ctx): Tx[] {
  return ctx.live.filter((t) => t.kind === "income" && t.status === "confirmed" && ctx.accounts.get(t.accountId)?.type !== "savings");
}
export const incomeBetween = (ctx: Ctx, from: Day, to: Day) => sum(incomeTx(ctx).filter((t) => bankDate(t) >= from && bankDate(t) <= to).map((t) => t.amount));
/** הפקדות לחיסכון פחות משיכות ממנו */
export const savedBetween = (ctx: Ctx, from: Day, to: Day): Agorot => {
  const s = sum(ctx.live.filter((t) => t.kind === "savings" && t.status === "confirmed" && ctx.accounts.get(t.accountId)?.type !== "savings" && bankDate(t) >= from && bankDate(t) <= to).map((t) => t.amount));
  return s === 0 ? 0 : -s;
};

/* ───────── יתרת בנק ───────── */

export interface Balance { accountId: string; amount: Agorot; asOf: Day; delta: Agorot }
function countsAfter(t: Tx, s: { date: Day; createdAt: string }): boolean {
  const d = bankDate(t);
  if (d > s.date) return true;
  return d === s.date && t.source === "manual" && t.createdAt > s.createdAt;
}
/** יתרה = צילום היתרה האחרון מהבנק + תנועות מאושרות שאחריו. בלי צילום יתרה אין יתרה, ולא מוצג אפס. */
export function balanceOf(ctx: Ctx, accountId: string): Balance | null {
  const snaps = ctx.state.snapshots.filter((s) => s.accountId === accountId && s.date <= ctx.today);
  if (!snaps.length) return null;
  const s = snaps.reduce((a, b) => (b.date > a.date || (b.date === a.date && b.createdAt > a.createdAt) ? b : a));
  const delta = sum(ctx.live.filter((t) => t.accountId === accountId && t.status === "confirmed" && bankDate(t) <= ctx.today && countsAfter(t, s)).map((t) => t.amount));
  return { accountId, amount: s.amount + delta, asOf: s.date, delta };
}
export function bankBalance(ctx: Ctx): { amount: Agorot; asOf: Day; missing: string[] } | null {
  const banks = ctx.state.accounts.filter((a) => a.type === "bank" && !a.archived);
  const bs = banks.map((a) => balanceOf(ctx, a.id));
  const ok = bs.filter((b): b is Balance => !!b);
  if (!ok.length) return null;
  return { amount: sum(ok.map((b) => b.amount)), asOf: ok.reduce((m, b) => (b.asOf < m ? b.asOf : m), ok[0].asOf), missing: banks.filter((_, i) => !bs[i]).map((b) => b.name) };
}
/** היסטוריית יתרה: הולכים אחורה וקדימה מצילומי היתרה דרך התנועות. */
export function balanceHistory(ctx: Ctx, accountId: string, from: Day, to: Day): { date: Day; amount: Agorot }[] {
  const snaps = ctx.state.snapshots.filter((s) => s.accountId === accountId).sort((a, b) => (a.date + a.createdAt < b.date + b.createdAt ? -1 : 1));
  if (!snaps.length) return [];
  const txs = ctx.live.filter((t) => t.accountId === accountId && t.status === "confirmed");
  if (!txs.length) return [{ date: snaps[snaps.length - 1].date, amount: snaps[snaps.length - 1].amount }];
  const first = txs.reduce((m, t) => (bankDate(t) < m ? bankDate(t) : m), snaps[0].date);
  const out: { date: Day; amount: Agorot }[] = [];
  const end = to < ctx.today ? to : ctx.today;
  for (let d = from > first ? from : first; d <= end; d = addDays(d, 1)) {
    const prev = [...snaps].reverse().find((s) => s.date <= d);
    if (prev) out.push({ date: d, amount: prev.amount + sum(txs.filter((t) => countsAfter(t, prev) && bankDate(t) <= d).map((t) => t.amount)) });
    else { const nxt = snaps[0]; out.push({ date: d, amount: nxt.amount - sum(txs.filter((t) => bankDate(t) > d && bankDate(t) <= nxt.date && !countsAfter(t, nxt)).map((t) => t.amount)) }); }
  }
  return out;
}

/* ───────── חיובים חוזרים ───────── */

export interface Recurring {
  key: string; merchant: string; accountId: string; categoryId: string; direction: "in" | "out"; amount: Agorot; // תמיד חיובי
  prevAmount: Agorot; count: number; first: Day; last: Day; next: Day; active: boolean; months: 1 | 2;
}
export function detectRecurring(ctx: Ctx): Recurring[] {
  const groups = new Map<string, Tx[]>();
  for (const t of ctx.live) {
    if (t.status !== "confirmed" || (t.instTotal && t.instTotal > 1)) continue;
    if (t.kind !== "expense" && t.kind !== "income" && t.kind !== "fee") continue;
    const n = normMerchant(t.merchant);
    if (!n) continue;
    const k = `${t.accountId}|${t.kind === "income" ? "in" : "out"}|${n}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
  }
  const out: Recurring[] = [];
  for (const [key, list] of groups) {
    if (list.length < 3) continue;
    list.sort((a, b) => (a.purchaseDate < b.purchaseDate ? -1 : 1));
    const l = list.slice(-6);
    const gaps = l.slice(1).map((t, i) => diffDays(t.purchaseDate, l[i].purchaseDate));
    const monthly = gaps.every((g) => g >= 25 && g <= 36);
    const bi = gaps.every((g) => g >= 54 && g <= 68);
    if (!monthly && !bi) continue;
    const amts = l.map((t) => Math.abs(t.amount));
    const lo = Math.min(...amts), hi = Math.max(...amts);
    if (hi > lo * (l[0].kind === "income" ? 2 : 1.6)) continue;
    const last = l[l.length - 1], months = monthly ? 1 : 2;
    // יום העוגן הוא היום השכיח המאוחר, כדי שחיוב ב-31 לא יזוז ל-28 לצמיתות
    const anchor = Math.max(...l.slice(-3).map((t) => dayOf(t.purchaseDate)));
    const next = addMonths(last.purchaseDate, months, anchor);
    out.push({
      key, merchant: last.merchant, accountId: last.accountId, categoryId: last.categoryId ?? "other", direction: last.kind === "income" ? "in" : "out",
      amount: amts[amts.length - 1], prevAmount: amts[amts.length - 2], count: list.length, first: list[0].purchaseDate, last: last.purchaseDate, next, months,
      active: diffDays(ctx.today, next) <= 10 && !ctx.state.settings.ignoredRecurring.includes(key),
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/* ───────── תחזית ───────── */

export type EventType = "card" | "commitment" | "recurring" | "pending" | "income";
export interface FlowEvent { date: Day; amount: Agorot; label: string; type: EventType; certain: boolean; estimated: boolean; refId: string }

export function commitmentDates(c: Commitment, from: Day, to: Day): Day[] {
  if (c.freq === "once") return c.startDate >= from && c.startDate <= to ? [c.startDate] : [];
  const step = c.freq === "monthly" ? 1 : c.freq === "bimonthly" ? 2 : 12;
  const out: Day[] = [];
  for (let i = 0; i < 1200; i++) {
    const d = addMonths(c.startDate, i * step);
    if (d > to || (c.endDate && d > c.endDate)) break;
    if (d >= from) out.push(d);
  }
  return out;
}
function alreadyHappened(ctx: Ctx, c: Commitment, date: Day): boolean {
  const key = c.merchantKey ? normMerchant(c.merchantKey) : normMerchant(c.name);
  return ctx.live.some((t) => {
    if (c.direction === "in" ? t.amount <= 0 : t.amount >= 0) return false;
    if (Math.abs(diffDays(t.purchaseDate, date)) > 8) return false;
    const n = normMerchant(t.merchant);
    if (key && (n.includes(key) || (n.length > 2 && key.includes(n)))) return true;
    return !c.merchantKey && c.categoryId !== null && t.categoryId === c.categoryId && Math.abs(Math.abs(t.amount) - c.amount) * 20 <= c.amount;
  });
}
const covers = (c: Commitment, r: Recurring) =>
  c.direction === r.direction && (normMerchant(c.merchantKey ?? c.name) === normMerchant(r.merchant)
    || (Math.abs(c.amount - r.amount) * 10 <= r.amount && Math.abs(dayOf(c.startDate) - dayOf(r.next)) <= 4 && c.freq !== "once" && c.freq !== "yearly"));

export function flowEvents(ctx: Ctx, to: Day, charges = cardCharges(ctx), recurring = detectRecurring(ctx)): FlowEvent[] {
  const { today } = ctx;
  const out: FlowEvent[] = [];
  const at = (d: Day) => (d < today ? today : d);
  const extra = new Map<string, FlowEvent>(); // חיובים חוזרים צפויים שיתווספו לחיוב הכרטיס
  const toCard = (accountId: string, purchase: Day, amount: Agorot) => {
    const card = ctx.accounts.get(accountId);
    const d = card?.billingDay ? nextBilling(purchase, card.billingDay) : addDays(purchase, 30);
    if (d > to) return;
    const k = `${accountId}|${d}`;
    const e = extra.get(k) ?? { date: d, amount: 0, label: `קבועים צפויים ב${card?.name ?? "כרטיס"}`, type: "card" as const, certain: true, estimated: true, refId: `${accountId}:extra` };
    e.amount += amount; extra.set(k, e);
  };
  for (const c of charges) if (!c.settled && c.date <= to && c.amount !== 0)
    out.push({ date: at(c.date), amount: c.amount, label: ctx.accounts.get(c.accountId)?.name ?? "כרטיס", type: "card", certain: true, estimated: c.estimated, refId: c.accountId });
  for (const t of ctx.live) if (ctx.accounts.get(t.accountId)?.type === "bank" && bankDate(t) <= to && ((t.status !== "confirmed" && (t.amount < 0 || bankDate(t) >= today)) || (t.status === "confirmed" && bankDate(t) > today)))
    out.push({ date: at(bankDate(t)), amount: t.amount, label: t.merchant, type: "pending", certain: t.amount < 0 || t.status === "confirmed", estimated: false, refId: t.id });
  for (const c of ctx.state.commitments) for (const d of commitmentDates(c, addDays(today, -5), to)) {
    if (alreadyHappened(ctx, c, d)) continue;
    const onCard = c.accountId && ctx.accounts.get(c.accountId)?.type === "card";
    if (c.direction === "out" && onCard) toCard(c.accountId!, at(d), -c.amount);
    else if (c.direction === "in" && d < today) continue; // הכנסה שלא הגיעה בזמן לא נחשבת
    else out.push({ date: at(d), amount: c.direction === "in" ? c.amount : -c.amount, label: c.name, type: c.direction === "in" ? "income" : "commitment", certain: c.direction === "out" || c.confirmed, estimated: false, refId: c.id });
  }
  for (const r of recurring) {
    if (!r.active || ctx.state.commitments.some((c) => covers(c, r))) continue;
    for (let i = 0, d = r.next; at(d) <= to; i++, d = addMonths(r.next, i * r.months, Math.max(dayOf(r.next), 1))) {
      if (r.direction === "in") { if (d >= today) out.push({ date: d, amount: r.amount, label: r.merchant, type: "income", certain: false, estimated: true, refId: r.key }); }
      else if (ctx.accounts.get(r.accountId)?.type === "card") toCard(r.accountId, at(d), -r.amount);
      else out.push({ date: at(d), amount: -r.amount, label: r.merchant, type: "recurring", certain: true, estimated: true, refId: r.key });
      if (i > 60) break;
    }
  }
  out.push(...extra.values());
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.amount - b.amount));
}

export interface PathPoint { date: Day; amount: Agorot }
export function projectPath(start: Agorot, events: FlowEvent[], from: Day, to: Day, include: (e: FlowEvent) => boolean): PathPoint[] {
  const out: PathPoint[] = [];
  let b = start, i = 0;
  const evs = events.filter(include);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    while (i < evs.length && evs[i].date <= d) b += evs[i++].amount;
    out.push({ date: d, amount: b });
  }
  return out;
}

/* ───────── סיכום חודש ו"בטוח להוציא" ───────── */

export interface MonthSummary {
  ym: string; income: Agorot; spend: Agorot; fixed: Agorot; variable: Agorot; saved: Agorot; net: Agorot; savingsRate: number;
}
export function monthSummary(ctx: Ctx, ym: string, rows = spendRows(ctx)): MonthSummary {
  const from = `${ym}-01`, to = dayInMonth(ym, 31);
  const r = rows.filter((x) => x.date >= from && x.date <= to);
  const spend = totalSpend(r), fixed = totalSpend(r.filter((x) => x.fixed));
  const income = incomeBetween(ctx, from, to), saved = savedBetween(ctx, from, to);
  return { ym, income, spend, fixed, variable: spend - fixed, saved, net: income - spend, savingsRate: income > 0 ? pct(saved, income) : 0 };
}
/** חודשים מלאים אחורה שיש בהם נתונים (לא כולל הנוכחי) */
export function fullMonths(ctx: Ctx, rows: SpendRow[], n: number): MonthSummary[] {
  const cur = monthOf(ctx.today);
  const first = rows.reduce<string | null>((m, r) => (!m || r.date < m ? r.date : m), null);
  if (!first) return [];
  const out: MonthSummary[] = [];
  for (let i = 1; i <= n; i++) {
    const ym = addMonthsYm(cur, -i);
    if (ym < monthOf(first)) break;
    const s = monthSummary(ctx, ym, rows);
    if (s.spend !== 0 || s.income !== 0) out.push(s);
  }
  return out;
}
export const avg = (xs: number[]): Agorot => (xs.length ? Math.round(sum(xs) / xs.length) : 0);

export interface Line { label: string; amount: Agorot; hint?: string }
export interface Safe {
  amount: Agorot | null; reason: "balance" | "budget" | "short" | "unknown"; daily: Agorot; daysLeft: number; horizon: Day; tightDay: Day | null;
  /** כסף פנוי לפי היתרה וההתחייבויות (יכול להיות שלילי = חסר) */
  cash: Agorot | null; budgetLeft: Agorot | null; cashLines: Line[]; budgetLines: Line[];
}

export interface Overview {
  today: Day; ym: string; balance: ReturnType<typeof bankBalance>; month: MonthSummary; safe: Safe;
  monthEndCertain: Agorot | null; monthEndExpected: Agorot | null; charges: CardCharge[]; events: FlowEvent[]; recurring: Recurring[]; rows: SpendRow[];
  outstanding: Agorot; futureInst: Agorot; path: PathPoint[]; pathExpected: PathPoint[]; disposable: Agorot | null; savingsLeft: Agorot; history: MonthSummary[];
}

export function overview(ctx: Ctx): Overview {
  const { today, state } = ctx, s = state.settings, ym = monthOf(today), eom = monthEnd(today);
  const charges = cardCharges(ctx), recurring = detectRecurring(ctx), rows = spendRows(ctx, charges);
  const month = monthSummary(ctx, ym, rows), history = fullMonths(ctx, rows, 6);
  const balance = bankBalance(ctx);

  // האופק: סוף החודש, או מועד החיוב שאליו תיכנס קנייה של היום, המאוחר מביניהם
  let horizon = eom;
  for (const a of state.accounts) if (a.type === "card" && !a.archived && a.billingDay) { const d = nextBilling(today, a.billingDay); if (d > horizon) horizon = d; }
  for (const c of charges) if (!c.settled && c.date > horizon && diffDays(c.date, today) <= 35) horizon = c.date;

  const far = addDays(today, 92);
  const events = flowEvents(ctx, far, charges, recurring);
  const start = balance?.amount ?? 0;
  const path = projectPath(start, events, today, far, (e) => e.certain);
  const pathExpected = projectPath(start, events, today, far, () => true);

  const savingsLeft = Math.max(0, s.savingsTarget - month.saved);
  const daysLeft = diffDays(eom, today) + 1;

  // ── לפי יתרה
  let cash: Agorot | null = null, tightDay: Day | null = null;
  const cashLines: Line[] = [];
  if (balance) {
    const window = path.filter((p) => p.date <= horizon);
    const tight = window.reduce((m, p) => (p.amount < m.amount ? p : m), window[0]);
    tightDay = tight.date;
    const upto = events.filter((e) => e.certain && e.date <= tight.date);
    const part = (f: (e: FlowEvent) => boolean) => sum(upto.filter(f).map((e) => e.amount));
    cash = tight.amount - s.reserve - savingsLeft;
    cashLines.push({ label: "יתרה בבנק", amount: balance.amount });
    const inc = part((e) => e.amount > 0 && e.type !== "card"), card = part((e) => e.type === "card"), bills = part((e) => e.amount < 0 && e.type !== "card");
    if (inc) cashLines.push({ label: "הכנסות שאישרת", amount: inc });
    if (card) cashLines.push({ label: "חיובי אשראי", amount: card, hint: "כולל תשלומים וקבועים צפויים" });
    if (bills) cashLines.push({ label: "חשבונות והתחייבויות", amount: bills });
    if (savingsLeft) cashLines.push({ label: "נותר להפקיד לחיסכון", amount: -savingsLeft });
    if (s.reserve) cashLines.push({ label: "רזרבת ביטחון", amount: -s.reserve });
  }

  // ── לפי תקציב
  const confirmedIn = sum(state.commitments.filter((c) => c.direction === "in" && c.confirmed && c.freq === "monthly" && c.startDate <= eom && (!c.endDate || c.endDate >= `${ym}-01`)).map((c) => c.amount));
  const incomeBase = Math.max(confirmedIn, month.income);
  const fixedKnown = Math.max(month.fixed, avg(history.slice(0, 3).map((h) => h.fixed)));
  const budgetLines: Line[] = [];
  let budgetLeft: Agorot | null = null, disposable: Agorot | null = null;
  if (s.spendingBudget !== null) {
    disposable = s.spendingBudget;
    budgetLines.push({ label: "תקציב חודשי שהגדרת", amount: disposable });
  } else if (incomeBase > 0) {
    disposable = incomeBase - fixedKnown - s.savingsTarget;
    budgetLines.push({ label: confirmedIn >= month.income ? "הכנסה חודשית מאושרת" : "הכנסות שהתקבלו החודש", amount: incomeBase }, { label: "הוצאות קבועות", amount: -fixedKnown });
    if (s.savingsTarget) budgetLines.push({ label: "יעד חיסכון", amount: -s.savingsTarget });
  }
  if (disposable !== null) {
    budgetLeft = disposable - month.variable;
    budgetLines.push({ label: "הוצאות משתנות עד עכשיו", amount: month.variable === 0 ? 0 : -month.variable });
  }

  let amount: Agorot | null = null, reason: Safe["reason"] = "unknown";
  if (cash !== null) {
    amount = budgetLeft !== null ? Math.min(cash, budgetLeft) : cash;
    reason = amount <= 0 ? "short" : budgetLeft !== null && budgetLeft < cash ? "budget" : "balance";
    amount = Math.max(0, amount);
  }
  const eomC = path.find((p) => p.date === eom)!.amount, eomE = pathExpected.find((p) => p.date === eom)!.amount;
  // קצב ההוצאה המשתנה שיורד ישירות מהבנק (לא באשראי) נוסף לאומדן בלבד
  const bankVar = sum(rows.filter((r) => !r.fixed && ctx.accounts.get(r.accountId)?.type === "bank" && r.categoryId !== UNITEMIZED.id && r.date > addDays(today, -60) && r.date <= today).map((r) => r.amount));
  const expectedVar = Math.round((Math.max(0, bankVar) * (daysLeft - 1)) / 60);
  return {
    today, ym, balance, month, history, charges, events, recurring, rows, path, pathExpected, disposable, savingsLeft,
    safe: { amount, reason, daily: amount === null ? 0 : floorDiv(amount, daysLeft), daysLeft, horizon, tightDay, cash, budgetLeft, cashLines, budgetLines },
    monthEndCertain: balance ? eomC : null, monthEndExpected: balance ? eomE - expectedVar : null,
    outstanding: -sum(charges.filter((c) => !c.settled).map((c) => c.amount)),
    futureInst: -sum(charges.filter((c) => !c.settled).map((c) => c.installments)),
  };
}

export interface CardUse { account: Account; used: Agorot; limit: Agorot | null; available: Agorot | null; pct: number | null; next: CardCharge | null }
/** ניצול מסגרת = כל מה שעוד לא חויב, כולל תשלומים עתידיים שתופסים מסגרת. */
export function cardUse(ctx: Ctx, charges = cardCharges(ctx)): CardUse[] {
  return ctx.state.accounts.filter((a) => a.type === "card" && !a.archived).map((account) => {
    const open = charges.filter((c) => c.accountId === account.id && !c.settled);
    const used = Math.max(0, -sum(open.map((c) => c.amount)));
    const limit = account.creditLimit;
    return { account, used, limit, available: limit === null ? null : limit - used, pct: limit ? pct(used, limit) : null, next: open.find((c) => c.date >= ctx.today) ?? open[0] ?? null };
  });
}

export function byCategory(rows: SpendRow[]): { categoryId: string; amount: Agorot; count: number }[] {
  const m = new Map<string, { categoryId: string; amount: Agorot; count: number }>();
  for (const r of rows) { const x = m.get(r.categoryId) ?? { categoryId: r.categoryId, amount: 0, count: 0 }; x.amount += r.amount; x.count++; m.set(r.categoryId, x); }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}
export function byMerchant(rows: SpendRow[]): { merchant: string; amount: Agorot; count: number }[] {
  const m = new Map<string, { merchant: string; amount: Agorot; count: number }>();
  for (const r of rows) { const k = normMerchant(r.merchant); const x = m.get(k) ?? { merchant: r.merchant, amount: 0, count: 0 }; x.amount += r.amount; x.count++; m.set(k, x); }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}
export { mulBps };
