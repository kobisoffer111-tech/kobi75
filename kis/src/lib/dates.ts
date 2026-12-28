/** תאריכים הם מחרוזות YYYY-MM-DD. כל החשבון נעשה ב-UTC כדי ששעון קיץ לא יזיז ימים. */
export type Day = string;
export const TZ = "Asia/Jerusalem";
const MS = 86_400_000;
const toMs = (d: Day) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fromMs = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

export function todayIL(now: Date = new Date()): Day {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function timeIL(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(now);
}
export const isDay = (s: unknown): s is Day =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toMs(s)) && fromMs(toMs(s)) === s;
export const addDays = (d: Day, n: number): Day => fromMs(toMs(d) + n * MS);
export const diffDays = (a: Day, b: Day): number => Math.round((toMs(a) - toMs(b)) / MS);
export const monthOf = (d: Day) => d.slice(0, 7);
export const dayOf = (d: Day) => +d.slice(8, 10);
export function daysInMonth(ym: string): number {
  return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
}
export function addMonthsYm(ym: string, n: number): string {
  const t = +ym.slice(0, 4) * 12 + (+ym.slice(5, 7) - 1) + n;
  return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}`;
}
/** 31 בינואר + חודש = 28/29 בפברואר. anchorDay שומר על יום החיוב המקורי לאורך השנה. */
export function addMonths(d: Day, n: number, anchorDay = dayOf(d)): Day {
  return dayInMonth(addMonthsYm(monthOf(d), n), anchorDay);
}
export const dayInMonth = (ym: string, day: number): Day =>
  `${ym}-${String(Math.min(day, daysInMonth(ym))).padStart(2, "0")}`;
export const monthStart = (d: Day): Day => `${monthOf(d)}-01`;
export const monthEnd = (d: Day): Day => dayInMonth(monthOf(d), 31);
/** שבוע ישראלי: ראשון עד שבת. */
export const weekStart = (d: Day): Day => addDays(d, -new Date(toMs(d)).getUTCDay());
export const weekday = (d: Day) => new Date(toMs(d)).getUTCDay();
export function eachDay(a: Day, b: Day): Day[] {
  const out: Day[] = [];
  for (let x = a; x <= b; x = addDays(x, 1)) out.push(x);
  return out;
}

/** תאריך ישראלי: DD/MM/YYYY, DD-MM-YY, DD.MM.YYYY או ISO. */
export function parseDay(v: unknown): Day | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : fromMs(v.getTime() + 12 * 3600_000 - (v.getTime() % 1000));
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) { const d = `${m[1]}-${m[2]}-${m[3]}`; return isDay(d) ? d : null; }
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})(?:\s|$)/.exec(s);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  const d = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isDay(d) ? d : null;
}

export const MONTHS_HE = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const WD = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
export const monthName = (ym: string, withYear = false) => `${MONTHS_HE[+ym.slice(5, 7) - 1]}${withYear ? ` ${ym.slice(0, 4)}` : ""}`;
export const shortDay = (d: Day) => `${dayOf(d)}.${+d.slice(5, 7)}`;
export const longDay = (d: Day) => `${dayOf(d)} ב${MONTHS_HE[+d.slice(5, 7) - 1]}`;
export function relDay(d: Day, today: Day): string {
  const n = diffDays(d, today);
  if (n === 0) return "היום";
  if (n === -1) return "אתמול";
  if (n === 1) return "מחר";
  return d.slice(0, 4) === today.slice(0, 4) ? `יום ${WD[weekday(d)]}, ${longDay(d)}` : `${longDay(d)} ${d.slice(0, 4)}`;
}

/** מועד החיוב הבא של כרטיס עבור קנייה בתאריך נתון. */
export function nextBilling(purchase: Day, billingDay: number): Day {
  const same = dayInMonth(monthOf(purchase), billingDay);
  return purchase < same ? same : dayInMonth(addMonthsYm(monthOf(purchase), 1), billingDay);
}
