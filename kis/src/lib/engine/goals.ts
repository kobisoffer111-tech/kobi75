import { addMonthsYm, diffDays, monthOf, type Day } from "../dates";
import { ceilDiv, mulBps, pct, type Agorot } from "../money";
import type { Goal } from "../types";
import { byCategory, fullMonths, type Ctx, type SpendRow } from "./core";

export interface GoalStatus { goal: Goal; pct: number; left: Agorot; monthsLeft: number | null; required: Agorot | null; doneYm: string | null; onTrack: boolean | null }
export function monthsUntil(from: Day, to: Day): number {
  const n = (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7));
  return Math.max(diffDays(to, from) > 0 ? 1 : 0, n);
}
export function goalStatus(g: Goal, today: Day): GoalStatus {
  const left = Math.max(0, g.target - g.saved);
  const monthsLeft = g.targetDate ? monthsUntil(today, g.targetDate) : null;
  const required = left === 0 ? 0 : monthsLeft === null ? null : ceilDiv(left, Math.max(1, monthsLeft));
  const doneYm = left === 0 ? monthOf(today) : g.monthly > 0 ? addMonthsYm(monthOf(today), Math.ceil(left / g.monthly)) : null;
  return { goal: g, pct: g.target > 0 ? Math.min(100, Math.floor((g.saved * 100) / g.target)) : 0, left, monthsLeft, required, doneYm, onTrack: required === null ? null : g.monthly >= required };
}
export const monthsToSave = (left: Agorot, monthly: Agorot): number | null => (left <= 0 ? 0 : monthly <= 0 ? null : Math.ceil(left / monthly));

export interface SimRow { categoryId: string; monthly: Agorot }
/** ממוצע חודשי לקטגוריה על פני עד 3 חודשים מלאים */
export function categoryAverages(ctx: Ctx, rows: SpendRow[]): { rows: SimRow[]; months: number } {
  const months = fullMonths(ctx, rows, 3);
  if (!months.length) return { rows: [], months: 0 };
  const set = new Set(months.map((m) => m.ym));
  const cats = byCategory(rows.filter((r) => set.has(monthOf(r.date))));
  return { months: months.length, rows: cats.map((c) => ({ categoryId: c.categoryId, monthly: Math.round(c.amount / months.length) })).filter((r) => r.monthly > 0) };
}
export const HORIZONS = [1, 3, 6, 12, 36, 60] as const;
export interface SimResult { extra: Agorot; base: Agorot; points: { months: number; added: Agorot; total: Agorot }[] }
/** cuts: אחוז קיצוץ (0 עד 100) לכל קטגוריה. חישוב לינארי ללא תשואה. */
export function simulate(avgs: SimRow[], cuts: Record<string, number>, base: Agorot): SimResult {
  let extra = 0;
  for (const r of avgs) extra += mulBps(r.monthly, Math.round((cuts[r.categoryId] ?? 0) * 100));
  return { extra, base, points: HORIZONS.map((months) => ({ months, added: extra * months, total: (extra + base) * months })) };
}
export { pct };
