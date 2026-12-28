import { describe, expect, it } from "vitest";
import { ceilDiv, formatMoney, mulBps, parseMoney, splitInstallments, sum } from "../src/lib/money";
import { addDays, addMonths, diffDays, nextBilling, parseDay, todayIL, weekStart } from "../src/lib/dates";
import { cardIssuer, classify } from "../src/lib/categories";

describe("כסף", () => {
  it("מפענח סכומים ישראליים בלי נקודה צפה", () => {
    const c: [unknown, number | null][] = [["1,234.56", 123456], ["₪45.90", 4590], ["45.9 ₪", 4590], ["-12.3", -1230], ["12.30-", -1230], ["(99.99)", -9999], ["1.234,56", 123456], ["12,5", 1250], ["\u200e-₪1,000", -100000], [0.1 + 0.2, 30], [1.005, 101], [19.99, 1999], [-0.004, 0], ["abc", null], ["", null], ["1,23,4", null], [null, null], ["0.005", 1], ["1.10 ILS", 110]];
    for (const [i, o] of c) expect(parseMoney(i), String(i)).toBe(o);
  });
  it("אלף פעמים 10 אגורות הם 100 שקל בדיוק", () => expect(sum(Array(1000).fill(parseMoney(0.1)))).toBe(10000));
  it("חלוקה לתשלומים שומרת על הסכום", () => { expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333]); for (const t of [-459990, 99999, 1, -7]) for (const n of [1, 3, 7, 12, 36]) expect(sum(splitInstallments(t, n))).toBe(t); });
  it("הצגה", () => { expect(formatMoney(-123456)).toBe("\u200e-₪1,234.56\u200e"); expect(formatMoney(100000)).toBe("\u200e₪1,000\u200e"); expect(formatMoney(150, { round: true })).toBe("\u200e₪2\u200e"); });
  it("אחוזים ועיגול", () => { expect(mulBps(10001, 1500)).toBe(1500); expect(ceilDiv(100, 3)).toBe(34); });
  it("דוחה סכום לא שלם", () => expect(() => sum([1.5])).toThrow());
});
describe("תאריכים", () => {
  it("סוף חודש, שנה מעוברת ומעבר שנה", () => { expect(addMonths("2026-01-31", 1)).toBe("2026-02-28"); expect(addMonths("2028-01-31", 1)).toBe("2028-02-29"); expect(addMonths("2026-12-15", 1)).toBe("2027-01-15"); expect(addMonths("2026-02-28", 1, 31)).toBe("2026-03-31"); });
  it("מעבר שעון קיץ בישראל לא מזיז ימים", () => { expect(addDays("2026-03-26", 2)).toBe("2026-03-28"); expect(diffDays("2026-11-01", "2026-10-20")).toBe(12); });
  it("היום לפי שעון ישראל", () => { expect(todayIL(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01"); expect(todayIL(new Date("2026-07-01T20:59:00Z"))).toBe("2026-07-01"); });
  it("מועד חיוב הבא", () => { expect(nextBilling("2026-12-09", 10)).toBe("2026-12-10"); expect(nextBilling("2026-12-10", 10)).toBe("2027-01-10"); expect(nextBilling("2026-01-30", 31)).toBe("2026-01-31"); });
  it("פורמטים", () => { for (const s of ["05/03/2026", "5.3.26", "05-03-2026", "2026-03-05", "05/03/2026 14:20"]) expect(parseDay(s)).toBe("2026-03-05"); expect(parseDay("31/02/2026")).toBeNull(); expect(weekStart("2026-12-28")).toBe("2026-12-27"); });
});
describe("סיווג", () => {
  const c = (m: string, a = -1000, t = "card") => classify(m, a, t, []);
  it("בתי עסק מוכרים", () => { const e: [string, string][] = [["שופרסל דיל סניף 32", "groceries"], ["סופר פארם", "health"], ["WOLT", "restaurants"], ["פז YELLOW", "fuel"], ["NETFLIX.COM", "subscriptions"], ["הראל ביטוח", "insurance"], ["ZARA IL", "clothing"], ["מקס סטוק", "shopping"], ["רב-קו אונליין", "transport"]]; for (const [m, k] of e) expect(c(m).categoryId, m).toBe(k); });
  it("לא מתבלבל ממחרוזת חלקית", () => { expect(c("העברה למיכאל", -1000, "bank").kind).toBe("expense"); expect(cardIssuer("העברה למיכאל")).toBeNull(); expect(c("ירדן שיווק").categoryId).toBe("other"); expect(c("מקס סטוק", -1000, "bank").kind).toBe("expense"); });
  it("תנועות בנק", () => { expect(c("כאל", -5, "bank").kind).toBe("card_debit"); expect(c("מקס איט פיננסים", -5, "bank").kind).toBe("card_debit"); expect(c("משיכת כספומט", -5, "bank").kind).toBe("cash"); expect(c("הפקדה לפיקדון", -5, "bank").kind).toBe("savings"); expect(c("משכורת", 5, "bank").kind).toBe("income"); expect(c("החזר", 5).kind).toBe("refund"); });
  it("כלל משתמש מנצח", () => expect(classify("שופרסל אונליין", -5, "card", [{ id: "r", pattern: "שופרסל אונליין", matchType: "contains", categoryId: "pets", kind: null, learned: true, createdAt: "" }])).toMatchObject({ categoryId: "pets", source: "rule" }));
});
