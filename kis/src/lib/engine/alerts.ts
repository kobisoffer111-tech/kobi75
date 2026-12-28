import { categoryMap, normMerchant } from "../categories";
import { addDays, dayOf, daysInMonth, diffDays, longDay, monthEnd, monthOf, shortDay, type Day } from "../dates";
import { formatMoney, pct, sum, type Agorot } from "../money";
import type { AlertType, Tx } from "../types";
import { avg, bankDataThrough, matchDebits, type Ctx, type Overview } from "./core";
import { goalStatus } from "./goals";

export type Tone = "info" | "warn" | "bad" | "good";
export interface Alert { id: string; type: AlertType; tone: Tone; title: string; body: string; amount?: Agorot; txIds?: string[]; section: "overview" | "transactions" | "accounts" | "budget" | "insights" | "settings"; date: Day }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

export interface BudgetUse { id: string; categoryId: string; name: string; amount: Agorot; used: Agorot; left: Agorot; pct: number }
export function budgetUse(ctx: Ctx, o: Overview, ym = o.ym): BudgetUse[] {
  const cats = categoryMap(ctx.state.categories);
  const rows = o.rows.filter((r) => monthOf(r.date) === ym);
  return ctx.state.budgets.map((b) => {
    const used = sum(rows.filter((r) => b.categoryId === "*" || r.categoryId === b.categoryId || cats.get(r.categoryId)?.parentId === b.categoryId).map((r) => r.amount));
    return { id: b.id, categoryId: b.categoryId, name: b.categoryId === "*" ? "כל ההוצאות" : cats.get(b.categoryId)?.name ?? "קטגוריה שנמחקה", amount: b.amount, used, left: b.amount - used, pct: pct(used, b.amount) };
  });
}

/** זוגות עסקאות זהות באותו כרטיס בהפרש של עד יום */
export function findDuplicates(ctx: Ctx, since: Day): [Tx, Tx][] {
  const xs = ctx.live.filter((t) => t.kind === "expense" && t.purchaseDate >= since && !(t.instTotal && t.instTotal > 1)).sort((a, b) => (a.purchaseDate + a.id < b.purchaseDate + b.id ? -1 : 1));
  const out: [Tx, Tx][] = [];
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length && diffDays(xs[j].purchaseDate, xs[i].purchaseDate) <= 1; j++)
    if (xs[i].accountId === xs[j].accountId && xs[i].amount === xs[j].amount && normMerchant(xs[i].merchant) === normMerchant(xs[j].merchant)) out.push([xs[i], xs[j]]);
  return out;
}

export function computeAlerts(ctx: Ctx, o: Overview): Alert[] {
  const { state, today } = ctx, s = state.settings, out: Alert[] = [];
  const M = (a: Agorot) => formatMoney(a);
  const push = (a: Omit<Alert, "date"> & { date?: Day }) => { if (s.alerts[a.type] !== false) out.push({ date: today, ...a }); };

  for (const b of budgetUse(ctx, o)) {
    const step = [100, 90, 75, 50].find((x) => b.used * 100 >= b.amount * x);
    if (step && b.amount > 0) push({ id: `budget:${b.id}:${o.ym}:${step}`, type: "budget", tone: step >= 100 ? "bad" : step >= 90 ? "warn" : "info", section: "budget",
      title: step >= 100 ? `תקציב ${b.name} נוצל במלואו` : `${step}% מתקציב ${b.name} נוצלו`, body: b.left >= 0 ? `נוצלו ${M(b.used)} מתוך ${M(b.amount)}. נשארו ${M(b.left)}.` : `חריגה של ${M(-b.left)} מתקציב של ${M(b.amount)}.`, amount: b.used });
  }

  const recent = addDays(today, -14);
  const exp = ctx.live.filter((t) => t.kind === "expense" && !(t.instTotal && t.instTotal > 1));
  for (const t of exp) {
    if (t.purchaseDate < recent || t.purchaseDate > today || -t.amount < 20_000) continue;
    const peers = exp.filter((x) => x.id !== t.id && x.categoryId === t.categoryId && x.purchaseDate < t.purchaseDate).map((x) => -x.amount);
    if (peers.length < 5) continue;
    const med = median(peers);
    if (-t.amount > med * 4) push({ id: `unusual:${t.id}`, type: "unusual", tone: "warn", section: "transactions", title: `עסקה חריגה: ${t.merchant}`, body: `${M(-t.amount)} ב-${shortDay(t.purchaseDate)}. עסקה טיפוסית בקטגוריה היא ${M(med)}.`, amount: -t.amount, txIds: [t.id], date: t.purchaseDate });
  }
  for (const [a, b] of findDuplicates(ctx, addDays(today, -45)))
    push({ id: `duplicate:${b.id}`, type: "duplicate", tone: "warn", section: "transactions", title: `אולי חויבת פעמיים: ${b.merchant}`, body: `שתי עסקאות של ${M(-b.amount)} ב-${shortDay(a.purchaseDate)}${a.purchaseDate === b.purchaseDate ? "" : ` וב-${shortDay(b.purchaseDate)}`}. אם זו טעות, הסכום להחזר הוא ${M(-b.amount)}.`, amount: -b.amount, txIds: [a.id, b.id], date: b.purchaseDate });

  for (const c of o.charges) {
    if (c.settled || c.amount >= 0) continue;
    const n = diffDays(c.date, today);
    if (n >= 0 && n <= s.upcomingDays) push({ id: `upcoming:${c.accountId}:${c.date}`, type: "upcoming", tone: "info", section: "accounts", title: `${ctx.accounts.get(c.accountId)?.name}: חיוב ${n === 0 ? "היום" : n === 1 ? "מחר" : `בעוד ${n} ימים`}`, body: `${M(-c.amount)} ${c.estimated ? "(לפי מה שידוע עד עכשיו) " : ""}ירדו ב-${longDay(c.date)}.`, amount: -c.amount });
  }

  if (o.balance) {
    const low = o.path.find((p) => p.amount < 0);
    if (o.balance.amount < 0) push({ id: `overdraft:now:${monthOf(today)}`, type: "overdraft", tone: "bad", section: "accounts", title: "החשבון במינוס", body: `היתרה היא ${M(o.balance.amount)}.`, amount: o.balance.amount });
    else if (low && diffDays(low.date, today) <= 45) push({ id: `overdraft:${low.date}`, type: "overdraft", tone: "bad", section: "accounts", title: `סיכון למינוס ב-${longDay(low.date)}`, body: `לפי ההתחייבויות הידועות וההכנסות שאישרת, היתרה תגיע ל-${M(low.amount)}. חסרים לפחות ${M(-low.amount)}.`, amount: low.amount });
    if (o.balance.amount >= 0 && o.balance.amount < s.lowBalance) push({ id: `low:${today}`, type: "lowBalance", tone: "warn", section: "accounts", title: "יתרה נמוכה", body: `נשארו ${M(o.balance.amount)} בחשבון. הסף שהגדרת הוא ${M(s.lowBalance)}.`, amount: o.balance.amount });
  }

  const d = dayOf(today), dim = daysInMonth(o.ym);
  const base = o.disposable ?? (o.history.length >= 2 ? avg(o.history.slice(0, 3).map((h) => h.variable)) : null);
  if (base && base > 0 && d >= 7) {
    const pace = Math.round((o.month.variable * dim) / d);
    if (pace * 100 > base * 115) push({ id: `excessive:${o.ym}:${Math.ceil(d / 7)}`, type: "excessive", tone: "warn", section: "budget", title: "קצב ההוצאות גבוה מהמתוכנן", body: `בקצב הנוכחי ההוצאות המשתנות יגיעו ל-${M(pace)} עד סוף החודש, ${M(pace - base)} יותר מ${o.disposable !== null ? "התקציב" : "הממוצע שלך"}.`, amount: pace - base });
  }

  for (const r of o.recurring) {
    if (r.direction !== "out" || !r.active) continue;
    if (diffDays(today, r.last) <= 40 && r.amount * 100 > r.prevAmount * 102 && ["subscriptions", "insurance"].includes(r.categoryId))
      push({ id: `price:${r.key}:${r.last}`, type: "priceIncrease", tone: "warn", section: "insights", title: `${r.merchant} התייקר`, body: `מ-${M(r.prevAmount)} ל-${M(r.amount)}. ההפרש בשנה: ${M((r.amount - r.prevAmount) * (12 / r.months))}.`, amount: r.amount - r.prevAmount, date: r.last });
    if (r.count === 3 && diffDays(today, r.last) <= 40) push({ id: `recurring:${r.key}`, type: "newRecurring", tone: "info", section: "insights", title: `זוהה חיוב קבוע חדש: ${r.merchant}`, body: `${M(r.amount)} ${r.months === 1 ? "בחודש" : "כל חודשיים"}, שהם ${M(r.amount * (12 / r.months))} בשנה.`, amount: r.amount, date: r.last });
  }

  if (s.savingsTarget > 0 && diffDays(monthEnd(today), today) <= 5 && o.savingsLeft > 0) push({ id: `savings:${o.ym}`, type: "missedSavings", tone: "warn", section: "budget", title: "יעד החיסכון החודשי עוד לא הושלם", body: `הופקדו ${M(o.month.saved)} מתוך ${M(s.savingsTarget)}. חסרים ${M(o.savingsLeft)}.`, amount: o.savingsLeft });
  for (const g of state.goals) {
    const st = goalStatus(g, today);
    if (st.left > 0 && g.targetDate && g.targetDate < today) push({ id: `goal:late:${g.id}`, type: "missedSavings", tone: "warn", section: "budget", title: `מועד היעד "${g.name}" עבר`, body: `חסרים ${M(st.left)}. אפשר לעדכן תאריך או סכום.`, amount: st.left });
    else if (st.onTrack === false && st.required) push({ id: `goal:${g.id}:${o.ym}`, type: "missedSavings", tone: "info", section: "budget", title: `היעד "${g.name}" בפיגור`, body: `כדי לעמוד בתאריך צריך ${M(st.required)} בחודש. מתוכננים ${M(g.monthly)}.`, amount: st.required - g.monthly });
  }

  for (const c of state.connections) if (c.status === "error") push({ id: `sync:${c.id}:${(c.lastAttemptAt ?? "").slice(0, 10)}`, type: "syncFailed", tone: "bad", section: "settings", title: "הסנכרון האחרון נכשל", body: `${c.lastError ?? "שגיאה לא ידועה"}. הנתונים הקודמים נשמרו.` });
  const through = bankDataThrough(ctx);
  if (state.accounts.some((a) => a.type === "bank") && (!through || diffDays(today, through) > s.staleDays))
    push({ id: `stale:${through ?? "none"}`, type: "stale", tone: "warn", section: "settings", title: "נתוני הבנק לא מעודכנים", body: through ? `המידע האחרון הוא מ-${longDay(through)}, לפני ${diffDays(today, through)} ימים. החישובים מבוססים עליו.` : "עוד לא יובאו נתונים מהבנק." });

  const review = state.transactions.filter((t) => t.review && t.status !== "cancelled");
  if (review.length) push({ id: `review:${review.length}:${review[review.length - 1].id}`, type: "review", tone: "info", section: "transactions", title: review.length === 1 ? "תנועה אחת ממתינה לבדיקה" : `${review.length} תנועות ממתינות לבדיקה`, body: "יש התאמות שהמערכת לא הייתה בטוחה בהן. הן נספרות עד שתחליט.", txIds: review.map((t) => t.id) });
  const old = ctx.live.filter((t) => t.status === "initiated" && diffDays(today, t.purchaseDate) > 35);
  if (old.length) push({ id: `orphans:${old.length}`, type: "review", tone: "info", section: "transactions", title: `${old.length === 1 ? "תשלום Apple Pay אחד" : `${old.length} תשלומי Apple Pay`} בלי אישור בדף הפירוט`, body: `סכום כולל: ${M(-sum(old.map((t) => t.amount)))}. ייתכן שהעסקה נדחתה או שחסר דף פירוט.`, txIds: old.map((t) => t.id) });
  for (const m of matchDebits(ctx, o.charges)) if (m.diff < 0 && diffDays(today, m.date) <= 60 && -m.diff > 100)
    push({ id: `recon:${m.txIds[0]}`, type: "review", tone: "info", section: "accounts", title: "פירוט הכרטיס גבוה מהחיוב בבנק", body: `ב-${longDay(m.date)} ירדו ${M(m.debit)}, אבל הפירוט מסתכם ב-${M(m.itemized)}. הפרש: ${M(-m.diff)}.`, amount: -m.diff, date: m.date });

  const rank: Record<Tone, number> = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone] || (a.date < b.date ? 1 : -1));
}
export function visibleAlerts(ctx: Ctx, alerts: Alert[]): (Alert & { read: boolean })[] {
  const st = new Map(ctx.state.alertStates.map((a) => [a.id, a]));
  return alerts.filter((a) => !st.get(a.id)?.dismissedAt).map((a) => ({ ...a, read: !!st.get(a.id)?.readAt }));
}
