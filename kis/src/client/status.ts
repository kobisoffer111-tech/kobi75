import { diffDays, longDay, type Day } from "../lib/dates";
import { bankDataThrough, matchDebits, type Ctx, type Overview } from "../lib/engine/core";
/** מצב הנתונים: מה המקור, עד איזה תאריך, וכמה אפשר לסמוך על המספרים */
export interface DataStatus { level: "good" | "partial" | "stale" | "none"; label: string; detail: string; source: string; through: Day | null }
export function dataStatus(ctx: Ctx, o: Overview): DataStatus {
  const t = bankDataThrough(ctx), s = ctx.state, live = s.connections.find((c) => c.lastSyncAt), last = [...s.imports].filter((i) => !i.undoneAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  const source = s.demo ? "נתוני דמו" : live ? "סנכרון Open Finance" : last ? "ייבוא קבצים" : "הזנה ידנית";
  if (!o.balance || !t) return { level: "none", label: "אין יתרת בנק", detail: "בלי יתרה אי אפשר לחשב כמה בטוח להוציא. אפשר להזין אותה ידנית או לייבא דף חשבון.", source, through: t };
  const age = diffDays(ctx.today, t), at = `נתוני בנק עד ${longDay(t)}`;
  if (age > s.settings.staleDays) return { level: "stale", label: `לא עודכן ${age} ימים`, detail: `${at}. המספרים מבוססים על המידע הזה ולא על היתרה של היום.`, source, through: t };
  const miss = matchDebits(ctx, o.charges).filter((m) => m.diff > 0 && diffDays(ctx.today, m.date) <= 65).length, open = s.transactions.filter((x) => x.review && x.status !== "cancelled").length, un = ctx.live.filter((x) => x.status === "initiated").length;
  const why = [miss && (miss === 1 ? "חיוב אשראי אחד בלי פירוט מלא" : `${miss} חיובי אשראי בלי פירוט מלא`), open && (open === 1 ? "תנועה אחת לבדיקה" : `${open} תנועות לבדיקה`), un && (un === 1 ? "תשלום Apple Pay אחד שלא אומת" : `${un} תשלומי Apple Pay שלא אומתו`)].filter(Boolean).join(", ");
  return why ? { level: "partial", label: "מדויק חלקית", detail: `${at}. נשארו: ${why}.`, source, through: t } : { level: "good", label: "מאומת", detail: `${at}, וכל חיובי האשראי תואמים לפירוט.`, source, through: t };
}
