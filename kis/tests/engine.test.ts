import { describe, expect, it } from "vitest";
import { cardCharges, cardUse, balanceHistory, futureInstallments, makeCtx, matchDebits, monthSummary, spendRows, totalSpend } from "../src/lib/engine/core";
import { computeAlerts } from "../src/lib/engine/alerts";
import { goalStatus, simulate } from "../src/lib/engine/goals";
import { ask, findAmount } from "../src/lib/engine/atlas";
import { demoState } from "../src/lib/demo";
import { splitInstallments } from "../src/lib/money";
import { addDays } from "../src/lib/dates";
import { acc, bank, cal, max, run, snap, state, tx } from "./helpers";

describe("הפרדה בין הוצאות, תזרים והתחייבויות", () => {
  const txs = [
    tx("bank", "2026-05-01", "משכורת", 1_000_000), tx("bank", "2026-05-01", "שכר דירה", -400_000), tx("bank", "2026-05-03", "הפקדה לפיקדון", -100_000),
    tx("cal", "2026-04-15", "שופרסל", -30_050, { billingDate: "2026-05-10" }), tx("cal", "2026-04-20", "ZARA", -19_990, { billingDate: "2026-05-10" }), tx("cal", "2026-04-28", "ZARA", 9_990, { billingDate: "2026-05-10" }),
    tx("bank", "2026-05-10", "כאל", -40_050), tx("cal", "2026-05-12", "וולט", -8_801, { billingDate: "2026-06-10" }),
  ];
  const { ctx, o } = run(state({ transactions: txs, snapshots: [snap("2026-05-15", 700_000)] }), "2026-05-15");
  it("חיוב מרוכז לא נספר פעמיים", () => {
    expect(monthSummary(ctx, "2026-04").spend).toBe(40_050); // 300.50 + 199.90 - 99.90
    expect(o.month.spend).toBe(408_801); expect(o.month.income).toBe(1_000_000); expect(o.month.saved).toBe(100_000); expect(o.month.savingsRate).toBe(10);
  });
  it("התאמה עד האגורה בין הבנק לפירוט", () => expect(matchDebits(ctx)).toMatchObject([{ issuer: "cal", debit: 40_050, itemized: 40_050, diff: 0 }]));
  it("רק מה שטרם חויב הוא התחייבות", () => { expect(o.outstanding).toBe(8_801); expect(cardCharges(ctx).map((c) => [c.date, c.amount, c.settled])).toEqual([["2026-05-10", -40_050, true], ["2026-06-10", -8_801, false]]); });
});

it("חיוב בנק בלי פירוט נספר כהוצאה ללא פירוט, ונעלם כשהפירוט מגיע", () => {
  const debit = tx("bank", "2026-05-10", "כאל", -50_000), a = tx("cal", "2026-04-15", "שופרסל", -30_000, { billingDate: "2026-05-10" }), b = tx("cal", "2026-04-16", "וולט", -20_000, { billingDate: "2026-05-10" });
  const total = (xs: typeof a[]) => totalSpend(spendRows(makeCtx(state({ transactions: xs }), "2026-05-20")));
  expect(total([debit])).toBe(50_000); expect(total([debit, a])).toBe(50_000); expect(total([debit, a, b])).toBe(50_000);
});

it("שני כרטיסים עם מועדי חיוב שונים, חיוב נדחה משבת", () => {
  const txs = [tx("cal", "2026-09-20", "א", -10_000, { billingDate: "2026-10-10" }), tx("max", "2026-09-20", "ב", -7_000, { billingDate: "2026-10-02" }), tx("bank", "2026-10-11", "כאל", -10_000)];
  const cs = cardCharges(makeCtx(state({ transactions: txs, snapshots: [snap("2026-10-11", 0)] }), "2026-10-12"));
  expect(cs.map((c) => [c.accountId, c.settled])).toEqual([["max", true], ["cal", true]]);
});

describe("תשלומים", () => {
  const parts = splitInstallments(-100_000, 3); // 333.34 + 333.33 + 333.33
  it("תשלומים עתידיים נגזרים מהאחרון שנראה, גם במעבר שנה", () => {
    const { ctx, o } = run(state({ transactions: [tx("cal", "2026-11-20", "KSP", parts[0], { instNo: 1, instTotal: 3, billingDate: "2026-12-10" })], snapshots: [snap("2026-12-01", 500_000)] }), "2026-12-01");
    expect(futureInstallments(ctx).map((v) => v.date)).toEqual(["2027-01-10", "2027-02-10"]);
    expect(o.outstanding).toBe(33_334 * 3); // אומדן לפי התשלום הראשון עד שיגיע השני
  });
  it("כשכל התשלומים רשומים הסכום מדויק והמסגרת תפוסה במלואה", () => {
    const { ctx, o } = run(state({ transactions: parts.map((a, i) => tx("cal", "2026-11-20", "KSP", a, { instNo: i + 1, instTotal: 3, billingDate: ["2026-12-10", "2027-01-10", "2027-02-10"][i] })), snapshots: [snap("2026-12-01", 500_000)] }), "2026-12-01");
    expect(o.outstanding).toBe(100_000); expect(cardUse(ctx).find((c) => c.account.id === "cal")).toMatchObject({ used: 100_000, available: 900_000, pct: 10 });
    expect(monthSummary(ctx, "2026-12").spend).toBe(33_334); expect(monthSummary(ctx, "2026-11").spend).toBe(0);
  });
});

it("ביטול לא נספר בשום תצוגה; זיכוי מקטין הוצאה והתחייבות", () => {
  const { o } = run(state({ transactions: [tx("cal", "2026-05-12", "KSP", -50_000, { status: "cancelled" }), tx("cal", "2026-05-12", "איקאה", -20_000), tx("cal", "2026-05-13", "איקאה", 5_000)], snapshots: [snap("2026-05-14", 100_000)] }), "2026-05-14");
  expect(o.month.spend).toBe(15_000); expect(o.outstanding).toBe(15_000);
});
it("מט\"ח: נספר הסכום בשקלים שחויב, והעמלה בנפרד", () => {
  const { o } = run(state({ transactions: [tx("cal", "2026-05-12", "AMAZON", -37_412, { origAmount: 10_000, origCurrency: "USD" }), tx("cal", "2026-05-12", "עמלת המרה מט\"ח", -1_122)], snapshots: [snap("2026-05-14", 100_000)] }), "2026-05-14");
  expect(o.month.spend).toBe(38_534);
});

describe("יתרה", () => {
  it("בלי צילום יתרה לא ממציאים אפס", () => { const { o } = run(state({ transactions: [tx("bank", "2026-05-01", "משכורת", 5)] }), "2026-05-02"); expect(o.balance).toBeNull(); expect(o.safe.amount).toBeNull(); expect(o.monthEndCertain).toBeNull(); });
  it("צילום + תנועות מאוחרות, כולל רישום ידני באותו יום", () => {
    const { o, ctx } = run(state({ snapshots: [snap("2026-05-10", 100_000)], transactions: [tx("bank", "2026-05-08", "קודם", -1), tx("bank", "2026-05-10", "ישן", -5_000), tx("bank", "2026-05-10", "ידני אחרי", -1_000, { source: "manual", createdAt: "2026-05-10T12:00:00Z" }), tx("bank", "2026-05-11", "חדש", -2_345), tx("bank", "2026-05-12", "ממתין", -9_999, { status: "pending" })] }), "2026-05-12");
    expect(o.balance!.amount).toBe(96_655);
    expect(balanceHistory(ctx, "bank", "2026-05-09", "2026-05-12").map((p) => p.amount)).toEqual([105_000, 99_000, 96_655, 96_655]);
  });
  it("יתרה שלילית", () => { const { ctx, o } = run(state({ snapshots: [snap("2026-05-10", -12_345)] }), "2026-05-11"); expect(o.balance!.amount).toBe(-12_345); expect(o.safe.amount).toBe(0); expect(o.safe.reason).toBe("short"); expect(computeAlerts(ctx, o).some((a) => a.type === "overdraft" && a.tone === "bad")).toBe(true); });
});

describe("בטוח להוציא", () => {
  const income = { id: "c1", name: "משכורת", direction: "in" as const, amount: 900_000, freq: "monthly" as const, startDate: "2026-01-01", endDate: null, accountId: "bank", categoryId: "income", confirmed: false, merchantKey: "משכורת", createdAt: "" };
  const base = { snapshots: [snap("2026-05-20", 500_000)], transactions: [tx("cal", "2026-05-12", "שופרסל", -120_000, { billingDate: "2026-06-10" })], settings: { reserve: 50_000, savingsTarget: 30_000 } as never };
  it("מנכה אשראי, רזרבה וחיסכון. הכנסה לא מאושרת לא נספרת", () => {
    const { o } = run(state({ ...base, commitments: [income] }), "2026-05-20");
    expect(o.safe.cash).toBe(500_000 - 120_000 - 50_000 - 30_000); expect(o.safe.daily).toBe(Math.floor(300_000 / 12)); expect(o.safe.horizon).toBe("2026-06-10");
    expect(o.safe.cashLines.reduce((t, l) => t + l.amount, 0)).toBe(o.safe.cash);
  });
  it("הכנסה מאושרת לא יכולה לכסות חור שנוצר לפניה", () => {
    const rent = { ...income, id: "c2", name: "שכר דירה", direction: "out" as const, amount: 450_000, startDate: "2026-01-28", merchantKey: "שכר דירה", categoryId: "housing" };
    const { o } = run(state({ ...base, commitments: [{ ...income, confirmed: true }, rent] }), "2026-05-20");
    expect(o.safe.tightDay).toBe("2026-05-28"); expect(o.safe.cash).toBe(500_000 - 450_000 - 80_000); expect(o.safe.amount).toBe(0);
    expect(o.path.find((p) => p.date === "2026-06-10")!.amount).toBe(500_000 - 450_000 + 900_000 - 120_000);
  });
  it("משכורת שכבר נכנסה לא נספרת שוב", () => {
    const { o } = run(state({ snapshots: [snap("2026-05-30", 100_000)], transactions: [tx("bank", "2026-05-30", "משכורת", 900_000)], commitments: [{ ...income, confirmed: true }] }), "2026-05-31");
    expect(o.events.filter((e) => e.type === "income" && e.date === "2026-06-01")).toHaveLength(0);
  });
  it("תקציב ידני מגביל כשהוא נמוך מהיתרה", () => { const { o } = run(state({ ...base, settings: { spendingBudget: 150_000 } as never }), "2026-05-20"); expect(o.safe.amount).toBe(30_000); expect(o.safe.reason).toBe("budget"); });
});

describe("חיובים חוזרים והתראות", () => {
  const subs = ["2026-01-31", "2026-02-28", "2026-03-31"].map((d, i) => tx("cal", d, "נטפליקס", i === 2 ? -6_990 : -5_490));
  it("מזהה חיוב חודשי בסוף חודש, התייקרות וחיוב חדש", () => {
    const { ctx, o } = run(state({ transactions: subs, snapshots: [snap("2026-04-02", 100_000)] }), "2026-04-02");
    expect(o.recurring[0]).toMatchObject({ amount: 6_990, prevAmount: 5_490, next: "2026-04-30", direction: "out" });
    const types = computeAlerts(ctx, o).map((a) => a.type); expect(types).toContain("priceIncrease"); expect(types).toContain("newRecurring");
  });
  it("תקציב, כפילות, עסקה חריגה וחיוב מתקרב", () => {
    const xs = [...Array(6)].map((_, i) => tx("cal", `2026-05-0${i + 1}`, `ארומה ${"אבגדהו"[i]}`, -3_000));
    const { ctx, o } = run(state({ transactions: [...xs, tx("cal", "2026-05-07", "מסעדת הים", -45_000), tx("max", "2026-05-06", "פנגו", -1_500), tx("max", "2026-05-06", "פנגו", -1_500), tx("cal", "2026-04-20", "וולט", -1_000, { billingDate: "2026-05-10" })], budgets: [{ id: "b", categoryId: "restaurants", amount: 70_000, createdAt: "" }], snapshots: [snap("2026-05-08", 900_000)] }), "2026-05-08");
    const a = computeAlerts(ctx, o); const has = (t: string) => a.find((x) => x.type === t);
    expect(has("budget")!.title).toContain("90%"); expect(has("duplicate")!.amount).toBe(1_500); expect(has("unusual")!.title).toContain("מסעדת הים"); expect(has("upcoming")!.amount).toBeGreaterThan(0);
  });
  it("סיכון למינוס ונתונים ישנים", () => {
    const { ctx, o } = run(state({ transactions: [tx("cal", "2026-05-01", "KSP", -80_000, { billingDate: "2026-06-10" })], snapshots: [snap("2026-05-05", 60_000)] }), "2026-05-20");
    const a = computeAlerts(ctx, o); expect(a.find((x) => x.type === "overdraft")!.amount).toBe(-20_000); expect(a.some((x) => x.type === "stale")).toBe(true);
  });
});

it("יעדים וסימולטור", () => {
  const g = { id: "g", name: "דירה", type: "home" as const, target: 1_000_000, saved: 100_000, monthly: 50_000, targetDate: "2027-04-30", priority: 1 as const, createdAt: "" };
  expect(goalStatus(g, "2026-12-28")).toMatchObject({ pct: 10, left: 900_000, monthsLeft: 4, required: 225_000, doneYm: "2028-06", onTrack: false });
  const s = simulate([{ categoryId: "a", monthly: 100_001 }, { categoryId: "b", monthly: 50_000 }], { a: 10, b: 50 }, 20_000);
  expect(s.extra).toBe(35_000); expect(s.points.map((p) => p.total)).toEqual([55_000, 165_000, 330_000, 660_000, 1_980_000, 3_300_000]);
});

describe("אטלס", () => {
  const today = "2026-12-28", { ctx, o } = run(demoState(today), today);
  it("מפענח סכומים", () => { expect(findAmount("רכישה של 2,000 שקל?")).toBe(200_000); expect(findAmount("לחסוך 50 אלף")).toBe(5_000_000); expect(findAmount("אלפיים שקל")).toBe(200_000); expect(findAmount("אצמצם ב-15%")).toBeNull(); });
  it("עונה על כל עשר השאלות מהאפיון, עם סכום בשקלים", () => {
    const qs = ["כמה כסף נשאר לי להוציא החודש?", "על מה אני מבזבז הכי הרבה כסף?", "איפה אני יכול לחסוך בלי לפגוע באיכות החיים שלי?", "כמה הוצאתי על דלק החודש?", "כמה כסף יישאר לי אחרי חיובי האשראי?", "האם אני יכול להרשות לעצמי רכישה של 2,000 שקל?", "כמה זמן ייקח לי לחסוך 50,000 שקל?", "מה יקרה אם אצמצם את ההוצאות שלי ב-15%?", "אילו מנויים כדאי לי לבדוק מחדש?", "האם ההוצאות שלי עלו ביחס לחודש הקודם?"];
    for (const q of qs) { const a = ask(q, ctx, o); expect(a.title, q).not.toContain("לא הבנתי"); expect(`${a.title}${a.text}${(a.lines ?? []).map((l) => l.amount)}`, q).toMatch(/₪|\d/); }
  });
  it("סכום הדלק זהה לסכום העסקאות", () => { const t = o.rows.filter((r) => r.categoryId === "fuel" && r.date >= "2026-12-01" && r.date <= today).reduce((s, r) => s + r.amount, 0); const a = ask("כמה הוצאתי על דלק החודש?", ctx, o); expect(a.lines!.reduce((s, l) => s + l.amount, 0)).toBe(t); });
  it("לא ממציא תשובה", () => { expect(ask("מה מזג האוויר?", ctx, o).title).toContain("לא הבנתי"); expect(ask("כמה הוצאתי על צוללות החודש?", ctx, o).title).toBe("לא מצאתי"); });
});

it("נתוני הדמו עקביים בכל יום בשנה, כולל סוף חודש ותחילת שנה", () => {
  for (const d of ["2026-01-01", "2026-02-28", "2026-10-11", "2026-12-31", "2028-02-29"]) {
    const { ctx, o } = run(demoState(d), d);
    for (const m of matchDebits(ctx).slice(1)) expect(m.diff, `${d} ${m.date}`).toBe(0);
    expect(Number.isInteger(o.safe.amount)).toBe(true); expect(o.path[o.path.length - 1].date).toBe(addDays(d, 92));
  }
});
void acc; void bank; void cal; void max;
