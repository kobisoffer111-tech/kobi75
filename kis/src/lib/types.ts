import type { Agorot } from "./money";
import type { Day } from "./dates";

export type Institution = "mizrahi" | "cal" | "max" | "other";
export type AccountType = "bank" | "card" | "savings" | "cash";
export interface Account {
  id: string; type: AccountType; institution: Institution; name: string; last4: string | null;
  creditLimit: Agorot | null; overdraftLimit: Agorot | null; billingDay: number | null;
  payFromId: string | null; externalId: string | null; archived: boolean; createdAt: string;
}
/**
 * expense: קנייה או חיוב. refund: זיכוי. income: הכנסה. fee: עמלה. cash: משיכת מזומן.
 * savings: העברה לחיסכון או השקעה. transfer: העברה פנימית. card_debit: חיוב חודשי מרוכז של חברת אשראי בבנק.
 */
export type TxKind = "expense" | "refund" | "income" | "fee" | "cash" | "savings" | "transfer" | "card_debit";
/** initiated: נקלט מ-Apple Pay ועדיין לא אומת. pending: דווח כממתין. confirmed: מופיע בדף רשמי או אושר ידנית. */
export type TxStatus = "initiated" | "pending" | "confirmed" | "cancelled";
export type TxSource = "manual" | "import" | "applepay" | "sync" | "demo";
export interface Tx {
  id: string; accountId: string; kind: TxKind; status: TxStatus;
  /** חתום: שלילי = כסף יוצא, חיובי = כסף נכנס */
  amount: Agorot;
  origAmount: number | null; origCurrency: string | null;
  purchaseDate: Day; postingDate: Day | null; billingDate: Day | null; billingEstimated: boolean; time: string | null;
  merchant: string; note: string | null;
  categoryId: string | null; categorySource: "auto" | "rule" | "manual" | "source";
  instNo: number | null; instTotal: number | null;
  source: TxSource; externalId: string | null; reference: string | null; importId: string | null;
  fixed: boolean | null; review: string | null; matchId: string | null; createdAt: string;
}
export interface Snapshot { id: string; accountId: string; date: Day; amount: Agorot; source: TxSource; importId: string | null; createdAt: string }
export interface Category { id: string; name: string; parentId: string | null; icon: string; fixed: boolean; createdAt: string }
export interface Rule { id: string; pattern: string; matchType: "contains" | "exact"; categoryId: string; kind: TxKind | null; learned: boolean; createdAt: string }
export interface Budget { id: string; categoryId: string; amount: Agorot; createdAt: string }
export type GoalType = "emergency" | "education" | "vacation" | "car" | "ring" | "home" | "investments" | "general";
export interface Goal {
  id: string; name: string; type: GoalType; target: Agorot; saved: Agorot; monthly: Agorot;
  targetDate: Day | null; priority: 1 | 2 | 3; createdAt: string;
}
export interface Commitment {
  id: string; name: string; direction: "in" | "out"; amount: Agorot; freq: "once" | "monthly" | "bimonthly" | "yearly";
  startDate: Day; endDate: Day | null; accountId: string | null; categoryId: string | null;
  /** הכנסה נספרת כבטוחה רק אחרי אישור מפורש */
  confirmed: boolean; merchantKey: string | null; createdAt: string;
}
export interface ImportRecord {
  id: string; profile: string; fileName: string; rowCount: number; added: number; merged: number; duplicates: number; flagged: number;
  report: ReconcileReport | null; undo: UndoData | null; undoneAt: string | null; createdAt: string;
}
export interface UndoData { merged: Tx[] }
export interface ReconcileReport { lines: { level: "ok" | "warn" | "info"; text: string }[] }
export interface AlertState { id: string; readAt: string | null; dismissedAt: string | null; pushedAt: string | null; createdAt: string }
export type AlertType =
  | "budget" | "unusual" | "duplicate" | "upcoming" | "lowBalance" | "overdraft" | "excessive" | "priceIncrease"
  | "newRecurring" | "missedSavings" | "syncFailed" | "stale" | "review";
export interface Settings {
  reserve: Agorot; savingsTarget: Agorot; spendingBudget: Agorot | null; lowBalance: Agorot;
  countCashAsSpending: boolean; lockMinutes: number; theme: "dark" | "light" | "system"; hideAmounts: boolean;
  pushDetails: boolean; upcomingDays: number; staleDays: number; alerts: Record<AlertType, boolean>; onboarded: boolean;
  ignoredRecurring: string[];
}
export const ALERT_LABELS: Record<AlertType, string> = {
  budget: "ניצול תקציב (50%, 75%, 90%, 100%)", unusual: "עסקה חריגה", duplicate: "חשד לחיוב כפול", upcoming: "חיוב אשראי מתקרב",
  lowBalance: "יתרה נמוכה", overdraft: "סיכון למינוס", excessive: "קצב הוצאות גבוה", priceIncrease: "התייקרות מנוי",
  newRecurring: "חיוב קבוע חדש", missedSavings: "פיגור ביעד חיסכון", syncFailed: "סנכרון נכשל", stale: "נתונים לא מעודכנים",
  review: "תנועות שממתינות לבדיקה",
};
export const DEFAULT_SETTINGS: Settings = {
  reserve: 0, savingsTarget: 0, spendingBudget: null, lowBalance: 50_000, countCashAsSpending: true, lockMinutes: 5, theme: "dark",
  hideAmounts: false, pushDetails: false, upcomingDays: 5, staleDays: 7, onboarded: false, ignoredRecurring: [],
  alerts: Object.fromEntries(Object.keys(ALERT_LABELS).map((k) => [k, true])) as Record<AlertType, boolean>,
};
export interface ConnectionInfo {
  id: string; provider: "financy"; status: "active" | "error" | "new"; lastSyncAt: string | null; lastAttemptAt: string | null;
  lastError: string | null; detail: { provider: string; status: string; dataThrough: string | null; consentExpires: string | null }[]; createdAt: string;
}
export interface IngestToken { id: string; accountId: string; label: string; lastUsedAt: string | null; createdAt: string }
export interface AppState {
  version: number; demo: boolean; settings: Settings;
  accounts: Account[]; transactions: Tx[]; snapshots: Snapshot[]; categories: Category[]; rules: Rule[]; budgets: Budget[];
  goals: Goal[]; commitments: Commitment[]; imports: ImportRecord[]; alertStates: AlertState[];
  connections: ConnectionInfo[]; ingestTokens: IngestToken[];
}
export const EMPTY_STATE: AppState = {
  version: 0, demo: false, settings: DEFAULT_SETTINGS, accounts: [], transactions: [], snapshots: [], categories: [], rules: [], budgets: [],
  goals: [], commitments: [], imports: [], alertStates: [], connections: [], ingestTokens: [],
};
export const INSTITUTIONS: Record<Institution, string> = { mizrahi: "מזרחי טפחות", cal: "כאל", max: "MAX", other: "אחר" };
export const KIND_LABELS: Record<TxKind, string> = {
  expense: "הוצאה", refund: "זיכוי", income: "הכנסה", fee: "עמלה", cash: "משיכת מזומן", savings: "חיסכון", transfer: "העברה פנימית", card_debit: "חיוב אשראי בבנק",
};
export const STATUS_LABELS: Record<TxStatus, string> = { initiated: "נקלטה מהאייפון, לא אומתה", pending: "ממתינה", confirmed: "מאושרת", cancelled: "בוטלה" };
