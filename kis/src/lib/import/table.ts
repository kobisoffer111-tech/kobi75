import { cardIssuer } from "../categories";
import { isDay, parseDay, type Day } from "../dates";
import { parseMoney, type Agorot } from "../money";
import type { Institution } from "../types";

export type Profile = "mizrahi" | "cal" | "max" | "generic";
export type Cell = string | number | Date | null;
export interface Sheet { name: string; rows: Cell[][] }

export const FIELDS = {
  date: "תאריך עסקה", postingDate: "תאריך ערך", billingDate: "תאריך חיוב", merchant: "בית עסק / תיאור", amount: "סכום חיוב", debit: "חובה", credit: "זכות",
  signed: "סכום עם סימן", balance: "יתרה", origAmount: "סכום מקורי", origCurrency: "מטבע מקורי", chargeCurrency: "מטבע חיוב", last4: "4 ספרות כרטיס",
  reference: "אסמכתה", note: "הערות", type: "סוג עסקה", category: "קטגוריה", ignore: "להתעלם",
} as const;
export type Field = keyof typeof FIELDS;
export type Mapping = Partial<Record<Exclude<Field, "ignore">, number>>;

export const normHeader = (v: Cell) => String(v ?? "").replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/["'״׳.:₪()]/g, "").replace(/[\s\-_/\\]+/g, " ").trim();

/** כינויי עמודות. הסדר קובע: ההתאמה הראשונה שמדויקת מנצחת, אחר כך "מכיל". */
const ALIASES: [Exclude<Field, "ignore">, string[]][] = [
  ["last4", ["4 ספרות אחרונות של כרטיס האשראי", "4 ספרות אחרונות", "ספרות אחרונות", "מספר כרטיס", "כרטיס"]],
  ["billingDate", ["תאריך חיוב", "מועד חיוב", "תאריך החיוב"]],
  ["postingDate", ["תאריך ערך", "יום ערך"]],
  ["date", ["תאריך עסקה", "תאריך רכישה", "תאריך העסקה", "תאריך פעולה", "תאריך ביצוע", "תאריך", "date"]],
  ["merchant", ["שם בית העסק", "שם בית עסק", "בית עסק", "סוג תנועה", "סוג פעולה", "תיאור התנועה", "תיאור פעולה", "תיאור", "הפעולה", "פרטים", "description", "merchant"]],
  ["origCurrency", ["מטבע עסקה מקורי", "מטבע עסקה", "מטבע מקור", "מטבע מקורי"]],
  ["origAmount", ["סכום עסקה מקורי", "סכום מקורי", "סכום עסקה", "סכום העסקה", "סכום קנייה", "סכום רכישה"]],
  ["chargeCurrency", ["מטבע חיוב", "מטבע לחיוב"]],
  ["amount", ["סכום חיוב", "סכום החיוב", "סכום לחיוב", "חיוב בשח", "סכום בשח"]],
  ["debit", ["חובה", "בחובה", "סכום חובה", "debit"]],
  ["credit", ["זכות", "בזכות", "סכום זכות", "credit"]],
  ["balance", ["יתרה", "יתרה בשח", "היתרה", "יתרה משוערכת", "balance"]],
  ["signed", ["סכום", "סכום הפעולה", "זכות חובה", "amount"]],
  ["reference", ["אסמכתא", "אסמכתה", "מספר אסמכתא", "reference"]],
  ["type", ["סוג עסקה", "סוג"]],
  ["category", ["קטגוריה", "ענף", "category"]],
  ["note", ["הערות", "הערה", "פירוט נוסף", "notes"]],
];

export function detectColumns(row: Cell[]): Mapping {
  const map: Mapping = {}, used = new Set<number>(), hs = row.map(normHeader);
  for (const exact of [true, false]) for (const [field, names] of ALIASES) {
    if (map[field] !== undefined) continue;
    for (const n of names) {
      const i = hs.findIndex((h, k) => !used.has(k) && h && h.length < 45 && (exact ? h.toLowerCase() === n : n.length > 4 && h.includes(n)));
      if (i >= 0) { map[field] = i; used.add(i); break; }
    }
  }
  return map;
}
const isHeader = (m: Mapping) => m.date !== undefined && (m.amount !== undefined || m.debit !== undefined || m.credit !== undefined || m.signed !== undefined || m.origAmount !== undefined) && (m.merchant !== undefined || m.balance !== undefined);

export interface RawRow {
  line: number; sheet: string; date: Day; postingDate: Day | null; billingDate: Day | null; merchant: string;
  /** חתום: שלילי = יוצא */ amount: Agorot; balance: Agorot | null; origAmount: number | null; origCurrency: string | null;
  last4: string | null; reference: string | null; note: string | null; instNo: number | null; instTotal: number | null; pending: boolean; cancelled: boolean;
}
export interface ParseResult {
  rows: RawRow[]; profile: Profile; kind: "bank" | "card"; skipped: { line: number; sheet: string; text: string; reason: string }[];
  headers: { sheet: string; row: number; cells: string[]; mapping: Mapping }[]; statedTotals: { billingDate: Day | null; last4: string | null; amount: Agorot }[];
}

export function installment(text: string): { no: number; total: number } | null {
  const m = /(?:תשלום|תש'?|payment)?\s*(\d{1,2})\s*(?:מתוך|מ-|מ|\/|of)\s*(\d{1,2})(?![\d/.])/i.exec(text);
  if (!m || !/תשלום|תש|מתוך|payment|of/i.test(text)) return null;
  const no = +m[1], total = +m[2];
  return no >= 1 && total >= 2 && no <= total && total <= 60 ? { no, total } : null;
}
export function currencyOf(v: Cell): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/₪|ש"?ח|שח|ILS|NIS|שקל/i.test(s)) return "ILS";
  if (/\$|USD|דולר/i.test(s)) return "USD";
  if (/€|EUR|אירו|יורו/i.test(s)) return "EUR";
  if (/£|GBP|ליש|סטרלינג|פאונד/i.test(s)) return "GBP";
  const m = /\b([A-Z]{3})\b/.exec(s);
  return m ? m[1] : null;
}
const last4Of = (v: Cell) => { const m = /(\d{4})\D*$/.exec(String(v ?? "").replace(/\.0$/, "")); return m ? m[1] : null; };
const textOf = (r: Cell[]) => r.filter((c) => c !== null && c !== "").map((c) => (c instanceof Date ? parseDay(c) : String(c))).join(" ");

export function guessProfile(fileName: string, sheets: Sheet[]): Profile {
  const head = `${fileName} ${sheets.map((s) => s.name + " " + s.rows.slice(0, 15).map(textOf).join(" ")).join(" ")}`;
  if (/מזרחי|טפחות|mizrahi/i.test(head)) return "mizrahi";
  const hs = sheets.flatMap((s) => s.rows.slice(0, 40)).map((r) => r.map(normHeader));
  if (hs.some((r) => r.includes("שם בית העסק") && r.some((x) => /4 ספרות/.test(x))) || /\bmax\b|מקס|לאומי קארד/i.test(head)) return "max";
  if (/כאל|\bcal\b|visacal|דיינרס/i.test(head)) return "cal";
  if (hs.some((r) => r.includes("תאריך ערך") && (r.includes("זכות") || r.includes("חובה")))) return "mizrahi";
  return "generic";
}
export const profileInstitution = (p: Profile): Institution => (p === "generic" ? "other" : p);

/**
 * מפענח גיליון לשורות. שורה שלא מובנת נרשמת ב-skipped עם סיבה, ולעולם לא נעלמת בשקט.
 * manual: מיפוי עמודות ידני שמחליף את הזיהוי האוטומטי (headerRow = אינדקס שורת הכותרות).
 */
export function parseSheets(sheets: Sheet[], profile: Profile, manual?: { sheet: string; headerRow: number; mapping: Mapping }): ParseResult {
  const res: ParseResult = { rows: [], profile, kind: "card", skipped: [], headers: [], statedTotals: [] };
  let bankVotes = 0, cardVotes = 0;
  for (const sh of sheets) {
    if (manual && manual.sheet !== sh.name) continue;
    let map: Mapping | null = null, ctxLast4: string | null = null, ctxBilling: Day | null = null;
    sh.rows.forEach((row, i) => {
      const text = textOf(row);
      if (!text.trim()) return;
      if (manual ? i === manual.headerRow : isHeader(detectColumns(row))) {
        map = manual ? manual.mapping : detectColumns(row);
        res.headers.push({ sheet: sh.name, row: i, cells: row.map((c) => normHeader(c)), mapping: map });
        if (map.debit !== undefined || map.credit !== undefined || (map.balance !== undefined && map.amount === undefined)) bankVotes++; else cardVotes++;
        return;
      }
      if (manual && i < manual.headerRow) return;
      const m: Mapping | null = map;
      const get = (f: keyof Mapping): Cell => (m && m[f] !== undefined ? row[m[f]!] ?? null : null);
      const date = m ? parseDay(get("date")) : null;
      if (!m || !date) {
        // שורת הקשר: כותרת כרטיס, מועד חיוב או סיכום
        const l4 = /(?:המסתיים ב|מסתיים ב|ספרות|כרטיס)[^\d]{0,25}(\d{4})(?!\d)/.exec(text) ?? /[-*xX]{2,}\s*(\d{4})(?!\d)/.exec(text);
        if (l4) ctxLast4 = l4[1];
        const bd = /(?:לחיוב|חיוב|מועד)[^\d]{0,25}(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4})/.exec(text);
        if (bd) ctxBilling = parseDay(bd[1]);
        if (/סה"?״?כ|total/i.test(text) || (bd && /\d[\d,]*\.\d{2}/.test(text.replace(bd[1], "")))) {
          const nums = row.map((c) => (typeof c === "number" ? parseMoney(c) : /\d[\d,]*\.\d{2}/.test(String(c ?? "")) ? parseMoney(/-?\d[\d,]*\.\d{2}/.exec(String(c))![0]) : null)).filter((x): x is number => x !== null && x !== 0);
          if (nums.length) res.statedTotals.push({ billingDate: ctxBilling, last4: ctxLast4, amount: nums[nums.length - 1] });
        } else if (m && row.filter((c) => c !== null && c !== "").length >= 3 && !l4 && !bd) res.skipped.push({ line: i + 1, sheet: sh.name, text: text.slice(0, 140), reason: "לא זוהה תאריך בשורה" });
        return;
      }
      const merchant = String(get("merchant") ?? "").replace(/\s+/g, " ").trim();
      const note = [get("note"), get("type")].map((x) => String(x ?? "").trim()).filter(Boolean).join(" · ") || null;
      const isBank = m.debit !== undefined || m.credit !== undefined || (m.balance !== undefined && m.amount === undefined);
      let amount: Agorot | null = null, pending = false;
      if (m.debit !== undefined || m.credit !== undefined) {
        const cr = parseMoney(get("credit")) ?? 0, db = parseMoney(get("debit")) ?? 0;
        amount = Math.abs(cr) - Math.abs(db);
      } else if (isBank) amount = parseMoney(get("signed"));
      else {
        const v = parseMoney(get("amount") ?? get("signed"));
        const cc = currencyOf(get("chargeCurrency"));
        if (cc && cc !== "ILS") { res.skipped.push({ line: i + 1, sheet: sh.name, text: text.slice(0, 140), reason: `חיוב במטבע ${cc}. יש להזין ידנית את הסכום בשקלים` }); return; }
        if (v !== null) amount = v === 0 ? 0 : -v;
        else {
          const o = parseMoney(get("origAmount")), oc = currencyOf(get("origCurrency")) ?? currencyOf(get("origAmount")) ?? "ILS";
          if (o !== null && oc === "ILS") { amount = o === 0 ? 0 : -o; pending = true; }
        }
      }
      if (amount === null) { res.skipped.push({ line: i + 1, sheet: sh.name, text: text.slice(0, 140), reason: "לא זוהה סכום בשקלים" }); return; }
      if (amount === 0) { res.skipped.push({ line: i + 1, sheet: sh.name, text: text.slice(0, 140), reason: "סכום אפס" }); return; }
      if (!merchant) { res.skipped.push({ line: i + 1, sheet: sh.name, text: text.slice(0, 140), reason: "חסר שם בית עסק" }); return; }
      const inst = isBank ? null : installment(note ?? "");
      const oc = currencyOf(get("origCurrency")) ?? currencyOf(get("origAmount"));
      const oa = parseMoney(get("origAmount"));
      res.rows.push({
        line: i + 1, sheet: sh.name, date, postingDate: isBank ? date : parseDay(get("postingDate")), billingDate: isBank ? null : parseDay(get("billingDate")) ?? ctxBilling, merchant, amount,
        balance: isBank ? parseMoney(get("balance")) : null, origAmount: oa, origCurrency: oc ?? (oa !== null ? "ILS" : null), last4: last4Of(get("last4")) ?? ctxLast4,
        reference: get("reference") !== null ? String(get("reference")).trim() || null : null, note, instNo: inst?.no ?? null, instTotal: inst?.total ?? null,
        pending: pending || /ממתינ|בקליטה|טרם נקלט/.test(`${note ?? ""} ${sh.name}`), cancelled: /עסקה מבוטלת|(^|\s)בוטלה/.test(note ?? ""),
      });
    });
  }
  res.kind = profile === "mizrahi" ? "bank" : profile === "cal" || profile === "max" ? "card" : bankVotes > cardVotes ? "bank" : "card";
  return res;
}

/* ───────── בקרת שלמות של דף בנק ───────── */
export interface ChainGap { after: RawRow; before: RawRow; diff: Agorot }
/** בודק שכל יתרה = היתרה הקודמת + התנועה. פער פירושו תנועה חסרה בקובץ. */
export function balanceChain(rows: RawRow[]): { gaps: ChainGap[]; checked: number; closing: { date: Day; amount: Agorot } | null; opening: { date: Day; amount: Agorot } | null } {
  const b = rows.filter((r) => r.balance !== null);
  if (!b.length) return { gaps: [], checked: 0, closing: null, opening: null };
  const run = (xs: RawRow[]) => { const gaps: ChainGap[] = []; for (let i = 1; i < xs.length; i++) { const diff = xs[i].balance! - (xs[i - 1].balance! + xs[i].amount); if (diff !== 0) gaps.push({ after: xs[i - 1], before: xs[i], diff }); } return gaps; };
  const fwd = run(b), rev = run([...b].reverse());
  // הקובץ יכול להיות מהחדש לישן או להפך. הכיוון הנכון הוא זה שהתאריכים עולים בו, ובשוויון זה עם פחות פערים
  const ascending = b[0].date < b[b.length - 1].date || (b[0].date === b[b.length - 1].date && fwd.length <= rev.length);
  const xs = ascending ? b : [...b].reverse();
  return { gaps: ascending ? fwd : rev, checked: xs.length, closing: { date: xs[xs.length - 1].date, amount: xs[xs.length - 1].balance! }, opening: { date: xs[0].date, amount: xs[0].balance! - xs[0].amount } };
}
export { cardIssuer, isDay };
