import { classify } from "./categories";
import { addDays, addMonths, addMonthsYm, dayInMonth, monthEnd, monthOf, nextBilling, weekday, type Day } from "./dates";
import { splitInstallments, sum } from "./money";
import { DEFAULT_SETTINGS, type Account, type AppState, type Tx } from "./types";

/** נתונים סינתטיים בלבד. אין בהם שום מידע אמיתי, והם נשמרים תחת משתמש נפרד. */
export function demoState(today: Day, uid: () => string = seqId()): AppState {
  let seed = 75;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const between = (a: number, b: number) => Math.round((a + rnd() * (b - a)) * 10) * 10;
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const now = `${today}T06:00:00.000Z`;
  const acc = (type: Account["type"], institution: Account["institution"], name: string, x: Partial<Account> = {}): Account => ({ id: uid(), type, institution, name, last4: null, creditLimit: null, overdraftLimit: null, billingDay: null, payFromId: null, externalId: null, archived: false, createdAt: now, ...x });
  const bank = acc("bank", "mizrahi", "עו\"ש מזרחי טפחות", { last4: "4410", overdraftLimit: 500_000 });
  const cal = acc("card", "cal", "כאל ויזה", { last4: "7712", creditLimit: 1_500_000, billingDay: 10, payFromId: bank.id });
  const max = acc("card", "max", "MAX מאסטרקארד", { last4: "3094", creditLimit: 1_000_000, billingDay: 2, payFromId: bank.id });
  const txs: Tx[] = [];
  const add = (a: Account, date: Day, merchant: string, amount: number, x: Partial<Tx> = {}) => {
    if (date > today && !x.billingDate) return;
    const c = classify(merchant, amount, a.type, []);
    txs.push({ id: uid(), accountId: a.id, kind: c.kind, status: "confirmed", amount, origAmount: null, origCurrency: null, purchaseDate: date, postingDate: a.type === "bank" ? date : null, billingDate: a.billingDay ? nextBilling(date, a.billingDay) : null, billingEstimated: false, time: null, merchant, note: null, categoryId: c.categoryId, categorySource: "auto", instNo: null, instTotal: null, source: "demo", externalId: null, reference: null, importId: null, fixed: null, review: null, matchId: null, createdAt: now, ...x });
  };
  const cur = monthOf(today), start = addMonthsYm(cur, -7);
  for (let i = 0; i <= 7; i++) {
    const ym = addMonthsYm(start, i), d = (n: number) => dayInMonth(ym, n);
    add(bank, d(1), "משכורת סטודיו נגה", 1_184_250 + (i % 3) * 21_035);
    if (i % 2) add(bank, d(18), "העברה מלקוח פרילנס", between(1200, 2900));
    add(bank, d(1), "שכר דירה", -430_000); add(bank, d(5), "חברת החשמל", -between(180, 340)); add(bank, d(12), "ארנונה עיריית רמת גן", -38_640);
    add(bank, d(3), "הפקדה לפיקדון חיסכון", -120_000); add(bank, d(20), "עמלת מסלול בנקאי", -1_290);
    if (i !== 2) add(bank, d(15), "משיכת מזומן כספומט", -pick([20_000, 30_000, 40_000]));
    add(cal, d(4), "נטפליקס", i >= 6 ? -6_990 : -5_490); add(cal, d(7), "ADOBE CREATIVE", -23_770, { origAmount: 6_099, origCurrency: "USD" }); add(max, d(9), "ספוטיפיי", -2_390);
    add(max, d(14), "סלקום", -7_990); add(cal, d(16), "הראל ביטוח רכב", -31_250); add(max, d(22), "חדר כושר הולמס פלייס", -24_900);
    if (i >= 5) add(cal, d(11), "CLAUDE.AI", -7_420, { origAmount: 2_000, origCurrency: "USD" });
    for (let k = 0; k < 6; k++) add(pick([cal, max]), d(2 + k * 5 + Math.floor(rnd() * 3)), pick(["שופרסל דיל", "רמי לוי שיווק השקמה", "יוחננוף", "מכולת השכונה"]), -between(85, 420));
    for (let k = 0; k < 8; k++) add(pick([cal, max]), d(1 + Math.floor(rnd() * 28)), pick(["וולט", "ארומה", "קפה גרג", "ג'פניקה", "שווארמה הקוסם", "לנדוור"]), -between(24, 165));
    for (let k = 0; k < 3; k++) add(cal, d(4 + k * 9), pick(["פז YELLOW", "סונול", "דור אלון"]), -between(180, 290));
    for (let k = 0; k < 4; k++) add(max, d(1 + Math.floor(rnd() * 28)), pick(["פנגו", "רב קו אונליין", "גט", "סלופארק"]), -between(8, 60));
    add(cal, d(13 + (i % 5)), pick(["סופר פארם", "BE פארם"]), -between(45, 190)); if (i % 2) add(max, d(24), pick(["יס פלאנט", "תיאטרון הקאמרי", "פאב הצוללת"]), -between(60, 240));
    if (i % 3 === 1) add(max, d(19), pick(["קסטרו", "ZARA", "פוקס"]), -between(140, 460)); if (i % 3 === 0) add(max, d(26), pick(["איקאה", "KSP", "AMAZON"]), -between(120, 690));
  }
  add(cal, dayInMonth(addMonthsYm(cur, -1), 21), "BOOKING.COM", -148_320, { origAmount: 39_800, origCurrency: "USD" }); add(cal, dayInMonth(addMonthsYm(cur, -1), 21), "עמלת המרה מט\"ח", -4_450);
  // רכישה בתשלומים: 10 תשלומים, כל תשלום שהגיע מועדו רשום
  const buy = dayInMonth(addMonthsYm(cur, -3), 8);
  splitInstallments(-459_990, 10).forEach((a, k) => { const bd = addMonths(nextBilling(buy, 10), k, 10); if (bd <= addMonths(nextBilling(today, 10), 0)) add(cal, buy, "KSP מחשבים", a, { instNo: k + 1, instTotal: 10, billingDate: bd, origAmount: 459_990, origCurrency: "ILS" }); });
  add(max, dayInMonth(addMonthsYm(cur, -1), 27), "ZARA", 21_990); // זיכוי
  // חיוב כפול לדוגמה + תשלום Apple Pay שטרם אומת
  const d2 = addDays(today, -4); add(max, d2, "קפה גרג", -6_800, { time: "09:12" }); add(max, d2, "קפה גרג", -6_800, { time: "09:13" });
  add(cal, today, "ארומה", -4_200, { status: "initiated", source: "applepay", time: "08:41", billingEstimated: true });
  // חיובים מרוכזים בבנק בדיוק לפי העסקאות
  for (const card of [cal, max]) {
    const dates = [...new Set(txs.filter((t) => t.accountId === card.id).map((t) => t.billingDate!))].sort();
    for (const bd of dates) { if (bd > today) continue; const total = sum(txs.filter((t) => t.accountId === card.id && t.billingDate === bd).map((t) => t.amount)); const wd = weekday(bd), post = addDays(bd, wd === 6 ? 1 : 0); if (post <= today && total < 0) add(bank, post, card === cal ? "כאל חיוב חודשי" : "מקס איט פיננסים", total); }
  }
  const bankSum = sum(txs.filter((t) => t.accountId === bank.id).map((t) => t.amount));
  const goal = (name: string, type: AppState["goals"][0]["type"], target: number, saved: number, monthly: number, months: number | null, priority: 1 | 2 | 3) => ({ id: uid(), name, type, target, saved, monthly, targetDate: months ? monthEnd(addMonths(today, months)) : null, priority, createdAt: now });
  return {
    version: 1, demo: true, settings: { ...DEFAULT_SETTINGS, reserve: 100_000, savingsTarget: 150_000, onboarded: true },
    accounts: [bank, cal, max], transactions: txs,
    snapshots: [{ id: uid(), accountId: bank.id, date: today, amount: Math.max(640_000, bankSum % 1_000_000), source: "demo", importId: null, createdAt: now }],
    categories: [], rules: [], imports: [], alertStates: [], connections: [], ingestTokens: [],
    budgets: [["groceries", 180_000], ["restaurants", 80_000], ["fuel", 75_000], ["fun", 35_000]].map(([c, a]) => ({ id: uid(), categoryId: c as string, amount: a as number, createdAt: now })),
    goals: [goal("קרן חירום", "emergency", 3_000_000, 1_140_000, 60_000, 24, 1), goal("מקדמה לדירה", "home", 25_000_000, 3_600_000, 70_000, 60, 2), goal("חופשה ביוון", "vacation", 900_000, 410_000, 60_000, 8, 3)],
    commitments: [{ id: uid(), name: "משכורת סטודיו נגה", direction: "in", amount: 1_184_250, freq: "monthly", startDate: `${addMonthsYm(cur, -6)}-01`, endDate: null, accountId: bank.id, categoryId: "income", confirmed: true, merchantKey: "משכורת סטודיו נגה", createdAt: now }],
  };
}
export function seqId() { let n = 0; return () => `demo-${++n}`; }
