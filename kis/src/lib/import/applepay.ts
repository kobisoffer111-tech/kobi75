import { classify } from "../categories";
import { nextBilling, timeIL, todayIL } from "../dates";
import { formatMoney, parseMoney } from "../money";
import type { Account, Rule, Tx } from "../types";
import { currencyOf } from "./table";

/** מפענח את מה ש-Shortcuts שולח. אין הבטחה מאפל לגבי הפורמט, ולכן כל שדה מטופל כטקסט חופשי. */
export function applePayTx(body: Record<string, unknown>, account: Account, rules: Rule[], id: string, now: Date): { tx: Tx; message: string } | { error: string } {
  const str = (k: string) => String(body[k] ?? "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 200);
  const rawAmount = str("amount"), merchant = str("merchant") || str("name") || "תשלום Apple Pay";
  const digits = parseMoney(rawAmount.replace(/[A-Za-z\u0590-\u05ff"'״]/g, ""));
  if (digits === null || digits === 0) return { error: "הסכום לא התקבל. ודא שבחרת את המשתנה 'סכום' מתוך קלט הקיצור" };
  const cur = currencyOf(rawAmount) ?? currencyOf(str("currency")) ?? "ILS";
  const amount = -Math.abs(digits), today = todayIL(now);
  if (Math.abs(amount) > 10_000_000) return { error: "סכום לא סביר" };
  const c = classify(merchant, amount, "card", rules);
  const foreign = cur !== "ILS";
  const tx: Tx = {
    id, accountId: account.id, kind: "expense", status: "initiated", amount: foreign ? 0 : amount, origAmount: Math.abs(amount), origCurrency: cur, purchaseDate: today, postingDate: null,
    billingDate: account.billingDay ? nextBilling(today, account.billingDay) : null, billingEstimated: true, time: timeIL(now), merchant, note: null, categoryId: c.categoryId, categorySource: c.source,
    instNo: null, instTotal: null, source: "applepay", externalId: null, reference: null, importId: null, fixed: null,
    review: foreign ? `עסקה ב-${cur}. הסכום בשקלים יתעדכן מדף הפירוט` : null, matchId: null, createdAt: now.toISOString(),
  };
  return { tx, message: `נרשם בכיס: ${foreign ? `${(Math.abs(amount) / 100).toFixed(2)} ${cur}` : formatMoney(-amount)} ב${merchant}` };
}
