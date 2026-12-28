import { existsSync, readFileSync } from "node:fs";
import * as XLSX from "@e965/xlsx";
import { describe, expect, it } from "vitest";
import { parseCsv, readPdf, readWorkbook } from "../src/lib/import/read-file";
import { balanceChain, guessProfile, installment, parseSheets, type ParseResult, type RawRow } from "../src/lib/import/table";
import { commitPlan, planImport, similarity, type InRow } from "../src/lib/import/match";
import { applePayTx } from "../src/lib/import/applepay";
import { fixVisual } from "../src/lib/import/pdf";
import { cardUse, makeCtx, matchDebits } from "../src/lib/engine/core";
import type { AppState } from "../src/lib/types";
import { cal, id, run, snap, state, tx } from "./helpers";

const book = (rows: unknown[][], name = "גיליון1", type: "xlsx" | "biff8" = "xlsx") => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name); return XLSX.write(wb, { type: "array", bookType: type }) as ArrayBuffer; };
const inRows = (r: ParseResult, accountId: string): InRow[] => r.rows.map((x) => ({ ...x, accountId }));
const commit = (rows: InRow[], s: AppState, today = "2026-06-15", r?: ParseResult) => commitPlan(planImport(rows, s), s, { importId: "imp", now: `${today}T10:00:00Z`, source: "import", id, today, statedTotals: r?.statedTotals });
const apply = (s: AppState, c: ReturnType<typeof commit>): AppState => { const u = new Map(c.update.map((t) => [t.id, t])); return { ...s, transactions: [...s.transactions.map((t) => u.get(t.id) ?? t), ...c.insert], snapshots: [...s.snapshots, ...c.snapshots] }; };

const MIZ = [["בנק מזרחי טפחות - תנועות בחשבון"], ["חשבון 123-456789"], [], ["תאריך", "תאריך ערך", "סוג תנועה", "זכות", "חובה", "יתרה בש\"ח", "אסמכתא"],
  ["10/06/2026", "10/06/2026", "כאל", "", "1,500.55", "8,499.45", "11"], ["02/06/2026", "02/06/2026", "חברת החשמל", "", "250.00", "10,000.00", "12"], ["01/06/2026", "01/06/2026", "משכורת", "9,000.00", "", "10,250.00", "13"]];
const MAX = [["max"], ["כל המשתמשים"], [], ["תאריך עסקה", "שם בית העסק", "קטגוריה", "4 ספרות אחרונות של כרטיס האשראי", "סוג עסקה", "סכום חיוב", "מטבע חיוב", "סכום עסקה מקורי", "מטבע עסקה מקורי", "תאריך חיוב", "הערות"],
  ["05-05-2026", "שופרסל דיל", "מזון", "2222", "רגילה", 123.45, "₪", 123.45, "₪", "02-06-2026", null], ["06-05-2026", "KSP", "חשמל", "2222", "תשלומים", 100.1, "₪", 1201.2, "₪", "02-06-2026", "תשלום 2 מתוך 12"],
  ["07-05-2026", "AMAZON", "שונות", "2222", "רגילה", 37.41, "₪", 10, "$", "02-06-2026", null], ["08-05-2026", "ZARA", "אופנה", "2222", "זיכוי", -80, "₪", -80, "₪", "02-06-2026", null], ["09-05-2026", "GITHUB", "שונות", "2222", "חו\"ל", 4, "$", 4, "$", "02-06-2026", null], ["סך הכל", null, null, null, null, 180.96]];
const CAL = [["פירוט עסקאות לכרטיס ויזה המסתיים ב-1111"], ["עסקאות לחיוב ב-10/06/2026: 1,500.55 ₪"], ["תאריך\nעסקה", "שם בית עסק", "סכום\nעסקה", "סכום\nחיוב", "סוג\nעסקה", "ענף", "הערות"],
  ["3/5/26", "רמי לוי", "₪ 500.55", "₪ 500.55", "רגילה", "מזון", ""], ["4/5/26", "פז YELLOW", "₪ 1,000.00", "₪ 1,000.00", "רגילה", "אנרגיה", ""]];

describe("זיהוי קבצים ועמודות", () => {
  it("מזרחי טפחות, xls ישן", async () => {
    const sh = await readWorkbook(book(MIZ, "תנועות", "biff8")); expect(guessProfile("a.xls", sh)).toBe("mizrahi");
    const r = parseSheets(sh, "mizrahi"); expect(r.kind).toBe("bank"); expect(r.rows.map((x) => [x.date, x.merchant, x.amount, x.balance])).toEqual([["2026-06-10", "כאל", -150055, 849945], ["2026-06-02", "חברת החשמל", -25000, 1000000], ["2026-06-01", "משכורת", 900000, 1025000]]);
    expect(balanceChain(r.rows)).toMatchObject({ gaps: [], closing: { amount: 849945 }, opening: { amount: 125000 } });
  });
  it("קובץ xls שהוא בעצם HTML", async () => {
    const html = `<html><meta charset="utf-8"><table>${MIZ.slice(3).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></html>`;
    const r = parseSheets(await readWorkbook(new TextEncoder().encode(html).buffer as ArrayBuffer), "mizrahi"); expect(r.rows).toHaveLength(3); expect(r.rows[0]).toMatchObject({ date: "2026-06-10", amount: -150055 });
  });
  it("MAX: תשלומים, מט\"ח, זיכוי, וחיוב דולרי שלא נעלם בשקט", async () => {
    const sh = await readWorkbook(book(MAX)); expect(guessProfile("x.xlsx", sh)).toBe("max"); const r = parseSheets(sh, "max");
    expect(r.rows.map((x) => x.amount)).toEqual([-12345, -10010, -3741, 8000]); expect(r.rows[1]).toMatchObject({ instNo: 2, instTotal: 12, billingDate: "2026-06-02", last4: "2222" }); expect(r.rows[2]).toMatchObject({ origAmount: 1000, origCurrency: "USD" });
    expect(r.skipped).toHaveLength(1); expect(r.skipped[0].reason).toContain("USD");
  });
  it("כאל: כרטיס, מועד חיוב וסכום מתוך הכותרת", async () => {
    const sh = await readWorkbook(book(CAL)); expect(guessProfile("כאל.xlsx", sh)).toBe("cal"); const r = parseSheets(sh, "cal");
    expect(r.rows).toHaveLength(2); expect(r.rows[0]).toMatchObject({ last4: "1111", billingDate: "2026-06-10", amount: -50055 }); expect(r.statedTotals).toEqual([{ billingDate: "2026-06-10", last4: "1111", amount: 150055 }]);
  });
  it("תאריכים אמיתיים של אקסל לא זזים ביום", async () => {
    const ws = XLSX.utils.aoa_to_sheet([["תאריך", "תיאור", "סכום"], [{ t: "n", v: 46022, z: "dd/mm/yyyy" }, "בדיקה", 10.1]]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "a");
    expect(parseSheets(await readWorkbook(XLSX.write(wb, { type: "array", bookType: "xlsx" })), "generic").rows[0]).toMatchObject({ date: "2025-12-31", amount: -1010 });
  });
  it("CSV בקידוד עברי ישן, וגרשיים בתוך שם", async () => {
    const heb = "תאריך,תיאור,סכום\r\n01/02/2026,מכולת בע\"מ,\"1,250.50\"\r\n"; const bytes = Uint8Array.from([...heb].map((c) => { const n = c.charCodeAt(0); return n >= 0x5d0 && n <= 0x5ea ? n - 0x5d0 + 0xe0 : n; }));
    expect(parseSheets(await readWorkbook(bytes.buffer), "generic").rows[0]).toMatchObject({ merchant: "מכולת בע\"מ", amount: -125050 });
    expect(parseCsv('a,"b ""c""",d')).toEqual([["a", 'b "c"', "d"]]);
  });
  it("מיפוי ידני", () => { const r = parseSheets([{ name: "s", rows: [["x", "y", "z"], ["01/02/2026", "חנות", "10"]] }], "generic", { sheet: "s", headerRow: 0, mapping: { date: 0, merchant: 1, amount: 2 } }); expect(r.rows[0].amount).toBe(-1000); });
  it("פענוח תשלומים", () => { expect(installment("תשלום 3 מתוך 12")).toEqual({ no: 3, total: 12 }); expect(installment("12/05")).toBeNull(); expect(installment("תשלום 9 מתוך 3")).toBeNull(); });
  it("עברית הפוכה ב-PDF", () => expect(fixVisual("05.321 לסרפוש")).toBe("שופרסל 05.321"));
});

describe("PDF", () => {
  const font = ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/freefont/FreeSans.ttf"].find(existsSync);
  for (const visual of [false, true]) it.skipIf(!font)(`דף חשבון, ${visual ? "סדר חזותי הפוך" : "סדר רגיל"}`, async () => {
    const { PDFDocument } = await import("pdf-lib"); const fk = (await import("@pdf-lib/fontkit")).default; const doc = await PDFDocument.create(); doc.registerFontkit(fk); const f = await doc.embedFont(readFileSync(font!)); const page = doc.addPage([600, 800]);
    const heb = (s: string) => (visual && /[א-ת]/.test(s) ? [...s].reverse().join("") : s); const xs = [540, 440, 330, 230, 100];
    const put = (cells: string[], y: number) => cells.forEach((c, i) => c && page.drawText(heb(c), { x: xs[i] - f.widthOfTextAtSize(c, 10) / 2, y, size: 10, font: f }));
    put(["תאריך", "סוג תנועה", "זכות", "חובה", "יתרה"], 700); put(["01/06/2026", "משכורת", "9,000.00", "", "10,250.00"], 680); put(["02/06/2026", "חברת החשמל", "", "250.00", "10,000.00"], 660);
    const r = parseSheets([await readPdf((await doc.save()).buffer as ArrayBuffer)], "mizrahi"); expect(r.rows.map((x) => [x.date, x.merchant, x.amount, x.balance])).toEqual([["2026-06-01", "משכורת", 900000, 1025000], ["2026-06-02", "חברת החשמל", -25000, 1000000]]);
  });
});

const row = (x: Partial<RawRow> & { accountId?: string }): InRow => ({ line: 1, sheet: "s", date: "2026-05-05", postingDate: null, billingDate: "2026-06-10", merchant: "שופרסל", amount: -1000, balance: null, origAmount: null, origCurrency: null, last4: null, reference: null, note: null, instNo: null, instTotal: null, pending: false, cancelled: false, accountId: "cal", ...x });
describe("כפילויות והתאמות", () => {
  it("ייבוא חוזר לא מוסיף כלום", async () => { const r = parseSheets(await readWorkbook(book(MAX)), "max"), rows = inRows(r, "max"); const s1 = apply(state({}), commit(rows, state({}))); expect(s1.transactions).toHaveLength(4); const c = commit(rows, s1); expect(c.counts).toEqual({ added: 0, merged: 0, duplicates: 4, flagged: 0 }); });
  it("ייבוא חלקי ואז מלא", () => { const all = [row({}), row({ merchant: "ארומה", amount: -200 }), row({ merchant: "KSP", amount: -300 })]; const s1 = apply(state({}), commit(all.slice(0, 2), state({}))); expect(commit(all, s1).counts).toMatchObject({ added: 1, duplicates: 2 }); });
  it("שתי קניות זהות באותו יום נשמרות, ולא נוספות שוב", () => { const two = [row({}), row({})]; const s1 = apply(state({}), commit(two, state({}))); expect(s1.transactions).toHaveLength(2); expect(commit(two, s1).counts.duplicates).toBe(2); const one = apply(state({}), commit([row({})], state({}))); expect(commit(two, one).counts).toMatchObject({ added: 1, duplicates: 1 }); });
  it("Apple Pay מתאמת לדף הפירוט ושומרת על תיקון קטגוריה ידני", () => {
    const ap = applePayTx({ amount: "‏10.00 ₪", merchant: "Shufersal שופרסל" }, cal, [], "ap", new Date("2026-05-04T18:00:00Z")); if ("error" in ap) throw new Error(); expect(ap.tx).toMatchObject({ amount: -1000, status: "initiated", purchaseDate: "2026-05-04", time: "21:00" });
    const s = state({ transactions: [{ ...ap.tx, categoryId: "pets", categorySource: "manual" }] }), c = commit([row({ merchant: "שופרסל דיל" })], s);
    expect(c.counts).toMatchObject({ added: 0, merged: 1 }); expect(c.update[0]).toMatchObject({ id: "ap", status: "confirmed", categoryId: "pets", source: "applepay", billingDate: "2026-06-10" }); expect(c.before[0].status).toBe("initiated"); expect(commit([row({ merchant: "שופרסל דיל" })], apply(s, c)).counts.duplicates).toBe(1);
  });
  it("Apple Pay במט\"ח מתאמת לפי הסכום המקורי", () => { const ap = applePayTx({ amount: "$20.00", merchant: "GITHUB" }, cal, [], "ap", new Date("2026-05-05T10:00:00Z")); if ("error" in ap) throw new Error(); expect(ap.tx).toMatchObject({ amount: 0, origAmount: 2000, origCurrency: "USD" }); const c = commit([row({ merchant: "GITHUB INC", amount: -7421, origAmount: 2000, origCurrency: "USD" })], state({ transactions: [ap.tx] })); expect(c.update[0]).toMatchObject({ amount: -7421, status: "confirmed", review: null }); });
  it("Apple Pay בלי סכום נדחית עם הסבר", () => expect(applePayTx({ merchant: "x" }, cal, [], "a", new Date())).toHaveProperty("error"));
  it("לא בטוח: נכנס ומסומן, לא נזרק", () => { const s = state({ transactions: [tx("cal", "2026-05-05", "חברה מוזרה", -1000, { source: "manual" }), tx("cal", "2026-05-20", "פז", -20000, { source: "manual" })] }); const c = commit([row({ merchant: "PAYPLUS 77" }), row({ date: "2026-05-20", merchant: "פז", amount: -21000 })], s); expect(c.counts).toMatchObject({ added: 2, flagged: 2 }); expect(c.insert[0].review).toContain("שם העסק שונה"); expect(c.insert[1].review).toContain("סכום שונה"); });
  it("תשלומים שונים של אותה קנייה אינם כפילות", () => { const s = apply(state({}), commit([row({ instNo: 1, instTotal: 3 })], state({}))); expect(commit([row({ instNo: 2, instTotal: 3, billingDate: "2026-07-10" })], s).counts.added).toBe(1); });
  it("דמיון שמות", () => { expect(similarity("שופרסל דיל ת\"א", "שופרסל")).toBeGreaterThan(0.8); expect(similarity("ארומה", "פנגו")).toBeLessThan(0.3); });
});

describe("בקרת שלמות", () => {
  it("תנועה חסרה בדף הבנק מתגלה עם סכום ותאריכים", () => { const rows = MIZ.map((r) => [...r]); rows.splice(5, 1); const r = parseSheets([{ name: "a", rows: rows as never }], "mizrahi"); const c = commit(inRows(r, "bank"), state({}), "2026-06-15", r); expect(c.report.lines.some((l) => l.level === "warn" && l.text.includes("₪250"))).toBe(true); });
  it("פער מול הייבוא הקודם", () => { const r = parseSheets([{ name: "a", rows: MIZ as never }], "mizrahi"); const ok = commit(inRows(r, "bank"), state({ snapshots: [snap("2026-05-31", 125000)] })); expect(ok.report.lines.some((l) => l.text.includes("ברצף"))).toBe(true); const bad = commit(inRows(r, "bank"), state({ snapshots: [snap("2026-05-31", 100000)] })); expect(bad.report.lines.some((l) => l.level === "warn" && l.text.includes("₪250"))).toBe(true); });
  it("מקצה לקצה: בנק + כאל מתיישבים עד האגורה", () => {
    const b = parseSheets([{ name: "a", rows: MIZ as never }], "mizrahi"), k = parseSheets([{ name: "כ", rows: CAL as never }], "cal"); let s = apply(state({}), commit(inRows(b, "bank"), state({}))); expect(run(s, "2026-06-15").o.rows.find((r) => r.categoryId === "unitemized")!.amount).toBe(150055);
    const c = commit(inRows(k, "cal"), s, "2026-06-15", k); expect(c.report.lines.filter((l) => l.level === "ok")).toHaveLength(2); s = apply(s, c); const { ctx, o } = run(s, "2026-06-15"); expect(matchDebits(ctx)[0].diff).toBe(0); expect(o.balance!.amount).toBe(849945); expect(o.rows.some((r) => r.categoryId === "unitemized")).toBe(false); expect(cardUse(makeCtx(s, "2026-06-15"))[0].used).toBe(0); expect(o.month.spend).toBe(25000);
  });
});
