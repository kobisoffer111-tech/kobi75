import { z } from "zod";
import { isDay } from "../lib/dates";

/** מקור אמת יחיד: ולידציה, עמודות SQL, והצפנה. enc = מוצפן AES-256-GCM לפני הכתיבה למסד. */
const day = z.string().refine(isDay, "תאריך לא תקין");
const money = z.number().int().min(-1e13).max(1e13);
const text = (n: number) => z.string().trim().max(n);
const ref = z.string().min(1).max(80);
const time = z.string().regex(/^\d{2}:\d{2}$/).nullable();
export type ColType = "text" | "bigint" | "int" | "bool" | "date" | "json";
interface Col { sql: string; type: ColType; enc?: boolean; zod: z.ZodTypeAny; fk?: string }
const col = (sql: string, type: ColType, zod: z.ZodTypeAny, x: Partial<Col> = {}): Col => ({ sql, type, zod, ...x });
const KIND = z.enum(["expense", "refund", "income", "fee", "cash", "savings", "transfer", "card_debit"]);

export const TABLES = {
  accounts: { table: "accounts", cols: {
    type: col("type", "text", z.enum(["bank", "card", "savings", "cash"])), institution: col("institution", "text", z.enum(["mizrahi", "cal", "max", "other"])),
    name: col("name_enc", "text", text(60).min(1), { enc: true }), last4: col("last4", "text", z.string().regex(/^\d{4}$/).nullable()),
    creditLimit: col("credit_limit", "bigint", money.nonnegative().nullable()), overdraftLimit: col("overdraft_limit", "bigint", money.nonnegative().nullable()),
    billingDay: col("billing_day", "int", z.number().int().min(1).max(31).nullable()), payFromId: col("pay_from_id", "text", ref.nullable()), externalId: col("external_id", "text", text(200).nullable()),
    archived: col("archived", "bool", z.boolean()),
  } },
  transactions: { table: "transactions", cols: {
    accountId: col("account_id", "text", ref, { fk: "accounts" }), kind: col("kind", "text", KIND), status: col("status", "text", z.enum(["initiated", "pending", "confirmed", "cancelled"])),
    amount: col("amount", "bigint", money), origAmount: col("orig_amount", "bigint", money.nullable()), origCurrency: col("orig_currency", "text", z.string().regex(/^[A-Z]{3}$/).nullable()),
    purchaseDate: col("purchase_date", "date", day), postingDate: col("posting_date", "date", day.nullable()), billingDate: col("billing_date", "date", day.nullable()), billingEstimated: col("billing_estimated", "bool", z.boolean()), time: col("time", "text", time),
    merchant: col("merchant_enc", "text", text(200).min(1), { enc: true }), note: col("note_enc", "text", text(500).nullable(), { enc: true }),
    categoryId: col("category_id", "text", ref.nullable()), categorySource: col("category_source", "text", z.enum(["auto", "rule", "manual", "source"])),
    instNo: col("inst_no", "int", z.number().int().min(1).max(120).nullable()), instTotal: col("inst_total", "int", z.number().int().min(1).max(120).nullable()),
    source: col("source", "text", z.enum(["manual", "import", "applepay", "sync", "demo"])), externalId: col("external_id", "text", text(200).nullable()), reference: col("reference_enc", "text", text(80).nullable(), { enc: true }),
    importId: col("import_id", "text", ref.nullable()), fixed: col("fixed", "bool", z.boolean().nullable()), review: col("review_enc", "text", text(300).nullable(), { enc: true }), matchId: col("match_id", "text", ref.nullable()),
  } },
  snapshots: { table: "balance_snapshots", cols: { accountId: col("account_id", "text", ref, { fk: "accounts" }), date: col("date", "date", day), amount: col("amount", "bigint", money), source: col("source", "text", z.enum(["manual", "import", "applepay", "sync", "demo"])), importId: col("import_id", "text", ref.nullable()) } },
  categories: { table: "categories", cols: { name: col("name", "text", text(40).min(1)), parentId: col("parent_id", "text", ref.nullable()), icon: col("icon", "text", text(20)), fixed: col("fixed", "bool", z.boolean()) } },
  rules: { table: "rules", cols: { pattern: col("pattern_enc", "text", text(200).min(1), { enc: true }), matchType: col("match_type", "text", z.enum(["contains", "exact"])), categoryId: col("category_id", "text", ref), kind: col("kind", "text", KIND.nullable()), learned: col("learned", "bool", z.boolean()) } },
  budgets: { table: "budgets", cols: { categoryId: col("category_id", "text", ref), amount: col("amount", "bigint", money.positive()) } },
  goals: { table: "goals", cols: {
    name: col("name_enc", "text", text(60).min(1), { enc: true }), type: col("type", "text", z.enum(["emergency", "education", "vacation", "car", "ring", "home", "investments", "general"])), target: col("target", "bigint", money.positive()),
    saved: col("saved", "bigint", money.nonnegative()), monthly: col("monthly", "bigint", money.nonnegative()), targetDate: col("target_date", "date", day.nullable()), priority: col("priority", "int", z.union([z.literal(1), z.literal(2), z.literal(3)])),
  } },
  commitments: { table: "commitments", cols: {
    name: col("name_enc", "text", text(80).min(1), { enc: true }), direction: col("direction", "text", z.enum(["in", "out"])), amount: col("amount", "bigint", money.positive()), freq: col("freq", "text", z.enum(["once", "monthly", "bimonthly", "yearly"])),
    startDate: col("start_date", "date", day), endDate: col("end_date", "date", day.nullable()), accountId: col("account_id", "text", ref.nullable()), categoryId: col("category_id", "text", ref.nullable()), confirmed: col("confirmed", "bool", z.boolean()), merchantKey: col("merchant_key_enc", "text", text(200).nullable(), { enc: true }),
  } },
  imports: { table: "imports", cols: {
    profile: col("profile", "text", text(20)), fileName: col("file_name_enc", "text", text(200), { enc: true }), rowCount: col("row_count", "int", z.number().int()), added: col("added", "int", z.number().int()), merged: col("merged", "int", z.number().int()),
    duplicates: col("duplicates", "int", z.number().int()), flagged: col("flagged", "int", z.number().int()), report: col("report_enc", "json", z.any(), { enc: true }), undo: col("undo_enc", "json", z.any(), { enc: true }), undoneAt: col("undone_at", "text", z.string().nullable()),
  } },
  alertStates: { table: "alert_states", cols: { readAt: col("read_at", "text", z.string().nullable()), dismissedAt: col("dismissed_at", "text", z.string().nullable()), pushedAt: col("pushed_at", "text", z.string().nullable()) } },
} as const satisfies Record<string, { table: string; cols: Record<string, Col> }>;
export type Coll = keyof typeof TABLES;
export const COLLS = Object.keys(TABLES) as Coll[];
export const colsOf = (c: Coll): Record<string, Col> => TABLES[c].cols as Record<string, Col>;

export const zodOf = (c: Coll) => z.object(Object.fromEntries(Object.entries(colsOf(c)).map(([k, v]) => [k, v.zod]))).strict();
export const settingsZod = z.object({
  reserve: money.nonnegative(), savingsTarget: money.nonnegative(), spendingBudget: money.nonnegative().nullable(), lowBalance: money.nonnegative(), countCashAsSpending: z.boolean(), lockMinutes: z.number().int().min(1).max(60),
  theme: z.enum(["dark", "light", "system"]), hideAmounts: z.boolean(), pushDetails: z.boolean(), upcomingDays: z.number().int().min(1).max(30), staleDays: z.number().int().min(1).max(60), alerts: z.record(z.string(), z.boolean()), onboarded: z.boolean(), ignoredRecurring: z.array(z.string().max(300)).max(500),
}).strict().partial();

const SQL: Record<ColType, string> = { text: "text", bigint: "bigint", int: "integer", bool: "boolean", date: "date", json: "text" };
const required = (z: z.ZodTypeAny) => !z.safeParse(null).success;
const NOT_USER = "user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE";

/** סכמת מסד הנתונים. RLS כפוי: גם שאילתה שגויה בקוד לא יכולה לקרוא נתונים של משתמש אחר. */
export function schemaSql(): string {
  const own: string[] = [];
  const out = [
    `CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY, name text NOT NULL, password_hash text, is_demo boolean NOT NULL DEFAULT false, settings jsonb NOT NULL DEFAULT '{}', version bigint NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS passkeys (id text PRIMARY KEY, ${NOT_USER}, public_key text NOT NULL, counter bigint NOT NULL, transports text, label text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz)`,
    `CREATE TABLE IF NOT EXISTS recovery_codes (code_hash text PRIMARY KEY, ${NOT_USER}, used_at timestamptz)`,
    `CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, id text NOT NULL UNIQUE, ${NOT_USER}, user_agent text, challenge text, unlocked_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), locked boolean NOT NULL DEFAULT false, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS login_challenges (id text PRIMARY KEY, challenge text NOT NULL, expires_at timestamptz NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS rate_limits (key text PRIMARY KEY, count integer NOT NULL, reset_at timestamptz NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS audit_log (id bigserial PRIMARY KEY, ${NOT_USER}, action text NOT NULL, detail text, created_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS connections (id text PRIMARY KEY, ${NOT_USER}, provider text NOT NULL, secret_enc text NOT NULL, status text NOT NULL DEFAULT 'new', last_sync_at timestamptz, last_attempt_at timestamptz, last_error text, detail jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS ingest_tokens (token_hash text PRIMARY KEY, id text NOT NULL UNIQUE, ${NOT_USER}, account_id text NOT NULL, label text NOT NULL, last_used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`,
    `CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint_hash text PRIMARY KEY, ${NOT_USER}, subscription_enc text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
  ];
  own.push("audit_log", "connections", "ingest_tokens", "push_subscriptions", "passkeys", "recovery_codes");
  for (const c of COLLS) {
    const t = TABLES[c].table;
    const cols = Object.values(colsOf(c)).map((x) => `${x.sql} ${SQL[x.type]}${required(x.zod) && !(x.type === "json") ? " NOT NULL" : ""}`);
    out.push(`CREATE TABLE IF NOT EXISTS ${t} (id text NOT NULL, ${NOT_USER}, ${cols.join(", ")}, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, id)${"accountId" in TABLES[c].cols && c !== "commitments" ? ", FOREIGN KEY (user_id, account_id) REFERENCES accounts(user_id, id) ON DELETE CASCADE" : ""})`);
    own.push(t);
  }
  out.push(
    `CREATE INDEX IF NOT EXISTS tx_user_date ON transactions (user_id, purchase_date)`, `CREATE INDEX IF NOT EXISTS tx_user_import ON transactions (user_id, import_id)`, `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS budgets_one_per_category ON budgets (user_id, category_id)`,
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kis_app') THEN CREATE ROLE kis_app NOLOGIN; END IF; END $$`,
    `DO $$ BEGIN EXECUTE format('GRANT kis_app TO %I', current_user); EXCEPTION WHEN OTHERS THEN NULL; END $$`,
    `GRANT USAGE ON SCHEMA public TO kis_app`, `GRANT SELECT, UPDATE ON users TO kis_app`, `GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO kis_app`,
    `ALTER TABLE users ENABLE ROW LEVEL SECURITY`, `DROP POLICY IF EXISTS own_row ON users`, `CREATE POLICY own_row ON users TO kis_app USING (id = current_setting('app.user_id', true)) WITH CHECK (id = current_setting('app.user_id', true))`,
  );
  for (const t of own) out.push(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${t} TO kis_app`, `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`, `DROP POLICY IF EXISTS own_rows ON ${t}`, `CREATE POLICY own_rows ON ${t} TO kis_app USING (user_id = current_setting('app.user_id', true)) WITH CHECK (user_id = current_setting('app.user_id', true))`);
  // Supabase חושף טבלאות ב-public דרך API ציבורי. RLS בלי מדיניות חוסם את anon ו-authenticated לחלוטין.
  for (const t of ["sessions", "login_challenges", "rate_limits"]) out.push(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
  return out.join(";\n") + ";";
}
