import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/app";
import { decrypt, encrypt } from "../src/server/crypto";
import { memoryDb, type Db } from "../src/server/db";
import { FINANCY_URLS, mapTx, signFactor } from "../src/server/sync/financy";
import { runSync } from "../src/server/sync/run";
import { encrypt as enc } from "../src/server/crypto";
import type { AppState } from "../src/lib/types";
import { makeCtx, overview } from "../src/lib/engine/core";

let db: Db, clock = new Date("2026-06-15T09:00:00Z");
const app = createApp(async () => ({ db, now: () => clock }));
const jar = () => { let cookie = ""; const call = async (method: string, path: string, body?: unknown, h: Record<string, string> = {}) => { const r = await app(new Request(`http://localhost:3000/api/${path}`, { method, headers: { host: "localhost:3000", ...(method !== "GET" ? { origin: "http://localhost:3000", "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...h }, body: body === undefined ? undefined : JSON.stringify(body) })); const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0]; const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null, headers: r.headers }; }; return { call, get cookie() { return cookie; } }; };
const me = jar(), PW = "סיסמה-ארוכה-123"; let codes: string[] = [];
const S = async (): Promise<AppState> => (await me.call("GET", "state")).body;
const account = (x: object) => ({ type: "card", institution: "cal", name: "כאל", last4: "1111", creditLimit: 1000000, overdraftLimit: null, billingDay: 10, payFromId: null, externalId: null, archived: false, ...x });
const row = (x: object) => ({ line: 1, sheet: "s", date: "2026-05-05", postingDate: null, billingDate: "2026-06-10", merchant: "שופרסל", amount: -12345, balance: null, origAmount: null, origCurrency: null, last4: null, reference: null, note: null, instNo: null, instTotal: null, pending: false, cancelled: false, ...x });

beforeAll(async () => { db = await memoryDb(); });
afterAll(() => db.close());

describe("כניסה ואבטחה", () => {
  it("הקמה חד-פעמית, עוגייה מוגנת", async () => {
    expect((await me.call("GET", "auth/status")).body.setup).toBe(true); expect((await me.call("POST", "auth/setup", { name: "קובי", password: "קצר" })).status).toBe(400);
    const r = await me.call("POST", "auth/setup", { name: "קובי", password: PW }); expect(r.status).toBe(200); codes = r.body.codes; expect(codes).toHaveLength(8); expect(r.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Strict/);
    expect((await jar().call("POST", "auth/setup", { name: "פולש", password: PW })).status).toBe(409);
  });
  it("בלי כניסה אין נתונים, ובקשה ממקור זר נחסמת", async () => { expect((await jar().call("GET", "state")).status).toBe(401); expect((await me.call("PATCH", "settings", { reserve: 1 }, { origin: "https://evil.example" })).status).toBe(403); });
  it("ייצור דורש קוד התקנה", async () => { const old = process.env.KIS_SETUP_CODE; process.env.KIS_SETUP_CODE = "abc"; expect((await jar().call("POST", "auth/setup", { name: "x", password: PW, code: "no" })).status).toBe(403); if (old) process.env.KIS_SETUP_CODE = old; else delete process.env.KIS_SETUP_CODE; });
  it("נעילה אוטומטית נאכפת בשרת", async () => { expect((await me.call("GET", "state")).status).toBe(200); clock = new Date(clock.getTime() + 6 * 60_000); expect((await me.call("GET", "state")).status).toBe(423); expect((await me.call("POST", "auth/unlock", { password: "wrong" })).status).toBe(403); expect((await me.call("POST", "auth/unlock", { password: PW })).status).toBe(200); expect((await me.call("GET", "state")).status).toBe(200); });
  it("חסימת ניחוש סיסמה", async () => { const j = jar(); const st: number[] = []; for (let i = 0; i < 10; i++) st.push((await j.call("POST", "auth/login", { password: "x" }, { "x-real-ip": "9.9.9.9" })).status); expect(st.filter((x) => x === 401)).toHaveLength(8); expect(st.at(-1)).toBe(429); });
  it("הצפנה קשורה למשתמש ולעמודה", () => { const c = encrypt("u1", "a", "שלום"); expect(decrypt("u1", "a", c)).toBe("שלום"); expect(() => decrypt("u2", "a", c)).toThrow(); expect(() => decrypt("u1", "b", c)).toThrow(); });
});

describe("נתונים", () => {
  it("יצירה, אימות קלט, וגרסה לסנכרון בין מכשירים", async () => {
    expect((await me.call("POST", "c/accounts", { id: "cal", ...account({}) })).status).toBe(200); expect((await me.call("POST", "c/accounts", { id: "bank", ...account({ type: "bank", institution: "mizrahi", name: "עו\"ש", billingDay: null }) })).status).toBe(200);
    expect((await me.call("POST", "c/budgets", { categoryId: "fuel", amount: 10.5 })).status).toBe(400); expect((await me.call("POST", "c/users", {})).status).toBe(404);
    const v = (await me.call("GET", "state")).headers.get("etag")!; expect((await me.call("GET", "state", undefined, { "if-none-match": v })).status).toBe(304); await me.call("PATCH", "settings", { reserve: 50000 }); expect((await me.call("GET", "state", undefined, { "if-none-match": v })).status).toBe(200); expect((await S()).settings.reserve).toBe(50000);
  });
  it("רישום ידני שנשלח פעמיים מהתור הלא מקוון נשמר פעם אחת", async () => { const t = { id: "off-1", accountId: "cal", kind: "expense", status: "confirmed", amount: -12345, origAmount: null, origCurrency: null, purchaseDate: "2026-05-05", postingDate: null, billingDate: null, billingEstimated: true, time: null, merchant: "שופרסל", note: "הערה סודית", categoryId: "groceries", categorySource: "manual", instNo: null, instTotal: null, source: "manual", externalId: null, reference: null, importId: null, fixed: null, review: null, matchId: null }; expect((await me.call("POST", "c/transactions", t)).status).toBe(200); await me.call("POST", "c/transactions", t); expect((await S()).transactions).toHaveLength(1); });
  it("בתי עסק והערות מוצפנים במסד", async () => { const [r] = await db.query<Record<string, string>>("SELECT * FROM transactions"); expect(JSON.stringify(r)).not.toMatch(/שופרסל|סודית/); expect(r.merchant_enc).toMatch(/^v1\./); });
  let importId = "";
  it("ייבוא ממזג עם הידני, וביטול מחזיר בדיוק את המצב הקודם", async () => {
    const before = (await S()).transactions; const r = await me.call("POST", "import", { profile: "cal", fileName: "דף.xlsx", overrides: {}, statedTotals: [], rows: [row({ accountId: "cal" }), row({ accountId: "cal", merchant: "פז", amount: -20000 })] });
    expect(r.body.counts).toEqual({ added: 1, merged: 1, duplicates: 0, flagged: 0 }); importId = r.body.id; let s = await S(); expect(s.transactions).toHaveLength(2); expect(s.transactions.find((t) => t.id === "off-1")).toMatchObject({ billingDate: "2026-06-10", note: "הערה סודית" });
    expect((await me.call("POST", `import/${importId}/undo`)).status).toBe(200); s = await S(); expect(s.transactions).toEqual(before); expect(s.imports[0].undoneAt).toBeTruthy(); expect((await me.call("POST", `import/${importId}/undo`)).status).toBe(404);
  });
  it("החלטה ידנית גוברת על ההצעה", async () => { const r = await me.call("POST", "import", { profile: "cal", fileName: "x", overrides: { "0": "new" }, statedTotals: [], rows: [row({ accountId: "cal" })] }); expect(r.body.counts.added).toBe(1); await me.call("POST", `import/${r.body.id}/undo`); });
  it("לומד מתיקון קטגוריה", async () => { await me.call("POST", "learn", { txId: "off-1", categoryId: "pets", all: true }); const r = await me.call("POST", "import", { profile: "cal", fileName: "y", overrides: {}, statedTotals: [], rows: [row({ accountId: "cal", date: "2026-06-01", billingDate: "2026-06-10" })] }); const s = await S(); expect(s.transactions.find((t) => t.importId === r.body.id)).toMatchObject({ categoryId: "pets", categorySource: "rule" }); });
  it("גיבוי, מחיקה ושחזור מחזירים את אותם נתונים", async () => { const ex = (await me.call("POST", "export", { password: PW })).body, a = await S(); expect((await me.call("POST", "wipe", { password: PW, confirm: "לא", scope: "data" })).status).toBe(400); await me.call("POST", "wipe", { password: PW, confirm: "מחק", scope: "data" }); expect((await S()).transactions).toHaveLength(0); expect((await me.call("POST", "restore", { password: PW, data: ex })).status).toBe(200); const b = await S(); expect(b.transactions).toEqual(a.transactions); expect(b.accounts).toEqual(a.accounts); expect(b.settings).toEqual(a.settings); });
});

describe("Apple Pay", () => {
  it("אסימון לכתיבה בלבד, הפעלה כפולה מסומנת, וביטול אסימון עובד", async () => {
    const t = (await me.call("POST", "tokens", { accountId: "cal", label: "כאל" })).body.token as string; const send = (body: object, tok = t) => app(new Request("http://localhost:3000/api/ingest/applepay", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
    const r = await send({ amount: "₪42.50", merchant: "ארומה", card: "CAL" }); expect(r.status).toBe(200); expect((await r.json()).message).toContain("ארומה"); clock = new Date(clock.getTime() + 1000); await send({ amount: "₪42.50", merchant: "ארומה" }); expect((await send({ merchant: "x" })).status).toBe(422); expect((await send({ amount: "1" }, "kis_" + "a".repeat(40))).status).toBe(401);
    const s = await S(), ap = s.transactions.filter((x) => x.source === "applepay"); expect(ap).toHaveLength(2); expect(ap[0]).toMatchObject({ status: "initiated", amount: -4250, billingDate: "2026-07-10", review: null }); expect(ap[1].review).toContain("פעמיים"); expect(JSON.stringify(s)).not.toContain(t);
    expect((await me.call("POST", `review/${ap[1].id}`, { action: "same" })).status).toBe(200); expect((await S()).transactions.filter((x) => x.source === "applepay" && x.status === "initiated")).toHaveLength(1);
    expect((await app(new Request("http://localhost:3000/api/state", { headers: { authorization: `Bearer ${t}` } }))).status).toBe(401); await me.call("DELETE", `tokens/${s.ingestTokens[0].id}`); expect((await send({ amount: "5" })).status).toBe(401);
  });
});

describe("בידוד", () => {
  it("דמו נפרד לגמרי מהנתונים האמיתיים", async () => { const d = jar(); expect((await me.call("POST", "demo")).status).toBe(409); await d.call("POST", "demo"); const ds = (await d.call("GET", "state")).body as AppState, s = await S(); expect(ds.demo).toBe(true); expect(ds.transactions.length).toBeGreaterThan(150); const ids = new Set(s.transactions.map((t) => t.id)); expect(ds.transactions.some((t) => ids.has(t.id))).toBe(false); expect((await d.call("PATCH", "c/transactions/off-1", { amount: -1 })).status).toBe(404); expect((await d.call("POST", "tokens", { accountId: ds.accounts[0].id, label: "x" })).status).toBe(403); await d.call("POST", "auth/logout"); expect(await db.query("SELECT 1 FROM users WHERE is_demo")).toHaveLength(0); expect((await S()).transactions.length).toBe(s.transactions.length); });
  it("RLS חוסם גם שאילתה בלי תנאי משתמש", async () => { await db.query("INSERT INTO users (id, name, is_demo) VALUES ('other', 'x', true)"); expect(await db.asUser("other", (q) => q.query("SELECT * FROM transactions"))).toHaveLength(0); const u = (await db.query<{ id: string }>("SELECT id FROM users WHERE NOT is_demo"))[0].id; await expect(db.asUser("other", (q) => q.query("INSERT INTO audit_log (user_id, action) VALUES ($1, 'x')", [u]))).rejects.toThrow(/row-level security/); await expect(db.asUser("other", (q) => q.query("SELECT * FROM sessions"))).rejects.toThrow(/permission denied/); });
});

describe("Financy מול שרת מדומה לפי החוזה שפורסם", () => {
  let srv: Server, urls = FINANCY_URLS, page2 = true, txs: object[] = [];
  const T = (id: string, d: string, amount: string, m: string, x: object = {}) => ({ id, status: "BOOKED", accountId: "k", merchantName: m, amount: { chargedAmount: { amount, currency: "ILS" } }, date: { transactionDate: d, valueDate: "2026-07-10" }, ...x });
  beforeAll(async () => {
    txs = [T("a", "2026-06-01", "100.10", "רמי לוי"), T("b", "2026-06-02", "50.00", "וולט"), T("c", "2026-06-03", "300.00", "KSP", { installments: { number: 2, total: 5 } }), T("d", "2026-06-04", "-20.00", "ZARA")];
    srv = createServer((q, r) => { const u = new URL(q.url!, "http://x"), send = (b: unknown, s = 200) => { r.statusCode = s; r.setHeader("content-type", "application/json"); r.end(JSON.stringify(b)); };
      if (u.pathname === "/token") { let b = ""; q.on("data", (x) => (b += x)); return void q.on("end", () => (JSON.parse(b).clientSecret === "ok" ? send({ accessToken: "T" }) : send({}, 401))); } if (q.headers.authorization !== "Bearer T") return send({}, 401); if (u.pathname === "/v2/connections") return send({ items: [{ id: "x", providerId: "cal", status: "ACTIVE", lastFetchedDataDate: "2026-06-15", expiryDate: "2026-12-01" }] });
      if (u.pathname === "/v2/data/accounts") return send({ items: [{ id: "k", accountType: "CARD", providerId: "cal", product: "Visa", accountNumber: "****1111" }, { id: "m", accountType: "CHECKING", providerId: "mizrahi", accountNumber: "12-345-4410", balances: [{ balanceType: "closingBooked", balanceAmount: { amount: "1234.56", currency: "ILS" } }] }], nextPage: null });
      if (u.searchParams.get("accountId") !== "k") return send({ items: [] }); if (!u.searchParams.get("nextPage")) return send({ items: txs.slice(0, 2), nextPage: "p2" }); return page2 ? send({ items: txs.slice(2) }) : send({}, 500); });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok)); const p = (srv.address() as { port: number }).port; urls = { auth: `http://127.0.0.1:${p}/token`, api: `http://127.0.0.1:${p}/v2` };
  });
  afterAll(() => { srv.close(); });
  it("סנכרון מלא, חוזר, רשומה שנעלמה, וכשל חלקי שלא פוגע בנתונים", async () => {
    const u = (await db.query<{ id: string }>("SELECT id FROM users WHERE NOT is_demo"))[0].id; await db.query("INSERT INTO connections (id, user_id, provider, secret_enc) VALUES ('fc', $1, 'financy', $2)", [u, enc(u, "connections.secret", JSON.stringify({ clientId: "1", clientSecret: "ok", userId: "2" }))]);
    const r = await runSync(db, u, "fc", clock, urls); expect(r.added).toBe(4); let s = await S(); const g = (id: string) => s.transactions.find((t) => t.externalId === id)!; expect(g("a")).toMatchObject({ amount: -10010, accountId: "cal", billingDate: "2026-07-10", source: "sync" }); expect(g("c")).toMatchObject({ instNo: 2, instTotal: 5 }); expect(g("d")).toMatchObject({ amount: 2000, kind: "refund" }); expect(overview(makeCtx(s, "2026-06-15")).balance!.amount).toBe(123456);
    expect((await runSync(db, u, "fc", clock, urls)).added).toBe(0); const n = (await S()).transactions.length;
    page2 = false; await expect(runSync(db, u, "fc", clock, urls)).rejects.toThrow("500"); s = await S(); expect(s.connections[0]).toMatchObject({ status: "error" }); expect(s.transactions.length).toBe(n); expect(g("d").status).toBe("confirmed");
    page2 = true; txs = [T("a", "2026-06-01", "100.10", "רמי לוי"), T("b2", "2026-06-02", "55.00", "וולט"), ...txs.slice(2)]; await runSync(db, u, "fc", clock, urls); s = await S(); expect(g("b").status).toBe("cancelled"); expect(g("b2").amount).toBe(-5500); expect(JSON.stringify(s)).not.toContain("clientSecret");
  });
  it("כיוון הסכום נקבע מראיות", () => { expect(signFactor([{ rawAmount: 500, merchant: "כאל" }, { rawAmount: -900, merchant: "משכורת" }], "bank")).toEqual({ factor: -1, evidence: "data" }); expect(mapTx({ id: "1", date: { transactionDate: "2026-01-01" }, amount: { chargedAmount: { amount: "5", currency: "USD" } } }, "card")).toHaveProperty("error"); });
});

it("שחזור עם קוד: פעם אחת בלבד, ומנתק מכשירים אחרים", async () => { const j = jar(); expect((await j.call("POST", "auth/recover", { code: codes[0].toLowerCase(), password: "סיסמה-חדשה-456" })).status).toBe(200); expect((await jar().call("POST", "auth/recover", { code: codes[0], password: "סיסמה-חדשה-789" })).status).toBe(401); expect((await me.call("GET", "state")).status).toBe(401); expect((await j.call("GET", "security")).body.codesLeft).toBe(7); expect((await j.call("POST", "wipe", { password: "סיסמה-חדשה-456", confirm: "מחק", scope: "account" })).body.gone).toBe(true); for (const t of ["users WHERE NOT is_demo", "transactions", "sessions", "audit_log", "connections"]) expect(await db.query(`SELECT 1 FROM ${t}`), t).toHaveLength(0); });
