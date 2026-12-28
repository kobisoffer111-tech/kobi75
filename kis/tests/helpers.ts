import { classify } from "../src/lib/categories";
import { makeCtx, overview } from "../src/lib/engine/core";
import { DEFAULT_SETTINGS, EMPTY_STATE, type Account, type AppState, type Tx } from "../src/lib/types";
let n = 0;
export const id = () => `t${++n}`;
export const acc = (x: Partial<Account> & Pick<Account, "id" | "type">): Account => ({ institution: "other", name: x.id, last4: null, creditLimit: null, overdraftLimit: null, billingDay: null, payFromId: null, externalId: null, archived: false, createdAt: "2026-01-01T00:00:00Z", ...x });
export const bank = acc({ id: "bank", type: "bank", institution: "mizrahi", name: "עו\"ש" });
export const cal = acc({ id: "cal", type: "card", institution: "cal", name: "כאל", last4: "1111", billingDay: 10, creditLimit: 1_000_000 });
export const max = acc({ id: "max", type: "card", institution: "max", name: "MAX", last4: "2222", billingDay: 2, creditLimit: 500_000 });
export const tx = (accountId: string, purchaseDate: string, merchant: string, amount: number, x: Partial<Tx> = {}): Tx => {
  const c = classify(merchant, amount, accountId === "bank" ? "bank" : "card", []);
  return { id: id(), accountId, kind: c.kind, status: "confirmed", amount, origAmount: null, origCurrency: null, purchaseDate, postingDate: null, billingDate: null, billingEstimated: false, time: null, merchant, note: null, categoryId: c.categoryId, categorySource: "auto", instNo: null, instTotal: null, source: "import", externalId: null, reference: null, importId: null, fixed: null, review: null, matchId: null, createdAt: "2026-01-01T00:00:00Z", ...x };
};
export const state = (x: Partial<AppState>): AppState => ({ ...EMPTY_STATE, accounts: [bank, cal, max], ...x, settings: { ...DEFAULT_SETTINGS, ...x.settings } });
export const snap = (date: string, amount: number, createdAt = `${date}T09:00:00Z`) => ({ id: id(), accountId: "bank", date, amount, source: "import" as const, importId: null, createdAt });
export const run = (s: AppState, today: string) => { const ctx = makeCtx(s, today); return { ctx, o: overview(ctx) }; };
