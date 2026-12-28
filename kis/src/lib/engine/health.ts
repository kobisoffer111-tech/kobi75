import { pct, sum } from "../money";
import { avg, balanceOf, cardUse, type Ctx, type Overview } from "./core";
export interface Health { id: string; label: string; value: string; level: "good" | "ok" | "bad"; why: string }
/** מדדי מצב. הספים הם כללי אצבע מקובלים, לא ייעוץ, ומוצגים יחד עם המדד. */
export function health(ctx: Ctx, o: Overview): Health[] {
  const h = o.history.slice(0, 3), out: Health[] = [], inc = sum(h.map((m) => m.income)), lv = (g: boolean, k: boolean): Health["level"] => (g ? "good" : k ? "ok" : "bad");
  const span = h.length === 1 ? "בחודש המלא האחרון" : `ב-${h.length} החודשים המלאים האחרונים`;
  if (h.length && inc > 0) {
    const s = pct(sum(h.map((m) => m.saved)), inc), f = pct(sum(h.map((m) => m.fixed)), inc);
    out.push({ id: "saving", label: "שיעור חיסכון", value: `${s}%`, level: lv(s >= 15, s >= 5), why: `מההכנסה ${span}. טוב: 15% ומעלה` }, { id: "fixed", label: "הוצאות קבועות", value: `${f}%`, level: lv(f <= 50, f <= 65), why: `מההכנסה ${span}. טוב: עד 50%` });
  }
  const u = cardUse(ctx, o.charges).filter((x) => x.limit), lim = sum(u.map((x) => x.limit!));
  if (lim) { const p = pct(sum(u.map((x) => x.used)), lim); out.push({ id: "credit", label: "ניצול אשראי", value: `${p}%`, level: lv(p <= 40, p <= 75), why: "מכל המסגרות יחד, כולל תשלומים עתידיים. טוב: עד 40%" }); }
  const spend = avg(h.map((m) => m.spend));
  if (o.balance && spend > 0) { const liquid = o.balance.amount + sum(ctx.state.accounts.filter((a) => a.type === "savings" && !a.archived).map((a) => balanceOf(ctx, a.id)?.amount ?? 0)) - o.outstanding, m = Math.max(0, Math.floor((liquid * 10) / spend) / 10); out.push({ id: "cushion", label: "כרית ביטחון", value: m < 1 ? "פחות מחודש" : m === 1 ? "חודש" : `${m} חודשים`, level: lv(m >= 3, m >= 1), why: "כמה חודשי הוצאה מכסים היתרה והחסכונות שרשמת, אחרי האשראי הפתוח. טוב: 3 ומעלה" }); }
  return out;
}
