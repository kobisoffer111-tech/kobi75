import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { z } from "zod";
import { classify, normMerchant } from "../lib/categories";
import { isDay, todayIL } from "../lib/dates";
import { demoState } from "../lib/demo";
import { applePayTx } from "../lib/import/applepay";
import { commitPlan, planImport, type InRow, type Planned } from "../lib/import/match";
import { DEFAULT_SETTINGS, type AppState, type Tx, type UndoData } from "../lib/types";
import { checkPassword, encrypt, hashPassword, hashToken, keyedHash, newId, safeEqual, token } from "./crypto";
import { getDb, type Db, type Q } from "./db";
import { clientIp, HttpError, json, origin, readJson } from "./http";
import { pushNewAlerts, pushReady, saveSubscription, sendPush, validSubscription } from "./push";
import { COLLS, settingsZod, TABLES, zodOf, type Coll } from "./schema";
import { audit, bump, fromDb, insert, list, loadState, remove, update } from "./store";
import { getToken, SyncError } from "./sync/financy";
import { runSync } from "./sync/run";

interface Session { token_hash: string; id: string; user_id: string; locked: boolean; last_seen_at: string | Date; expires_at: string | Date; challenge: string | null; is_demo: boolean; settings: { lockMinutes?: number }; version: number; name: string }
export interface Env { db: Db; now: () => Date }
const COOKIE = "kis_session", DAY = 86_400_000;

const cookieOf = (req: Request) => /(?:^|;\s*)(?:__Host-)?kis_session=([A-Za-z0-9_-]{20,})/.exec(req.headers.get("cookie") ?? "")?.[1] ?? null;
function setCookie(req: Request, value: string, maxAge: number) {
  const secure = origin(req).startsWith("https:");
  return `${secure ? "__Host-" : ""}${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
async function limit(db: Db, key: string, max: number, seconds: number) {
  const [r] = await db.query<{ count: number }>(`INSERT INTO rate_limits (key, count, reset_at) VALUES ($1, 1, now() + make_interval(secs => $2)) ON CONFLICT (key) DO UPDATE SET count = CASE WHEN rate_limits.reset_at < now() THEN 1 ELSE rate_limits.count + 1 END, reset_at = CASE WHEN rate_limits.reset_at < now() THEN excluded.reset_at ELSE rate_limits.reset_at END RETURNING count`, [keyedHash(key), seconds]);
  if (r.count > max) throw new HttpError(429, "יותר מדי ניסיונות. נסה שוב בעוד כמה דקות", "rate");
}
async function openSession(env: Env, req: Request, userId: string, days: number): Promise<string> {
  const t = token(), exp = new Date(env.now().getTime() + days * DAY).toISOString(), n = env.now().toISOString();
  await env.db.query("DELETE FROM sessions WHERE expires_at < $1", [n]);
  await env.db.query("INSERT INTO sessions (token_hash, id, user_id, user_agent, expires_at, unlocked_at, last_seen_at) VALUES ($1, $2, $3, $4, $5, $6, $6)", [hashToken(t), newId(), userId, (req.headers.get("user-agent") ?? "").slice(0, 200), exp, n]);
  return setCookie(req, t, days * 86_400);
}
async function session(env: Env, req: Request): Promise<Session | null> {
  const t = cookieOf(req);
  if (!t) return null;
  const [s] = await env.db.query<Session>("SELECT s.*, u.is_demo, u.settings, u.version, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > $2", [hashToken(t), env.now().toISOString()]);
  if (!s) return null;
  const idle = env.now().getTime() - new Date(s.last_seen_at).getTime();
  if (!s.is_demo && !s.locked && idle > (s.settings.lockMinutes ?? DEFAULT_SETTINGS.lockMinutes) * 60_000) { s.locked = true; await env.db.query("UPDATE sessions SET locked = true WHERE token_hash = $1", [s.token_hash]); }
  if (!s.locked && idle > 15_000) await env.db.query("UPDATE sessions SET last_seen_at = $2 WHERE token_hash = $1", [s.token_hash, env.now().toISOString()]);
  return s;
}
const owner = async (db: Db) => (await db.query<{ id: string; password_hash: string; name: string }>("SELECT id, password_hash, name FROM users WHERE NOT is_demo LIMIT 1"))[0] ?? null;
const parse = <T extends z.ZodTypeAny>(s: T, v: unknown): z.infer<T> => { const r = s.safeParse(v); if (!r.success) throw new HttpError(400, `ערך לא תקין: ${r.error.issues.map((i) => i.path.join(".") || i.message).slice(0, 3).join(", ")}`); return r.data; };
const Password = z.string().min(10, "לפחות 10 תווים").max(200);
const rp = (req: Request) => ({ rpID: new URL(origin(req)).hostname, origin: origin(req) });
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64url");

/** שינוי נתונים: טרנזקציה אחת, נעילת שורת המשתמש, והעלאת מספר הגרסה לסנכרון בין מכשירים */
async function mutate<T>(env: Env, userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  return env.db.asUser(userId, async (q) => { await q.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]); const r = await fn(q); await bump(q, userId); return r; });
}
async function recoveryCodes(q: Q, userId: string): Promise<string[]> {
  await q.query("DELETE FROM recovery_codes WHERE user_id = $1", [userId]);
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", codes = Array.from({ length: 8 }, () => { const b = Buffer.from(token(15), "base64url"); const s = [...b].map((x) => A[x % 32]).join(""); return `${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10, 15)}`; });
  for (const c of codes) await q.query("INSERT INTO recovery_codes (code_hash, user_id) VALUES ($1, $2)", [keyedHash(c), userId]);
  return codes;
}
async function checkRefs(q: Q, userId: string, coll: Coll, row: Record<string, unknown>) {
  if (coll !== "accounts" && row.accountId) { const r = await q.query("SELECT 1 FROM accounts WHERE user_id = $1 AND id = $2", [userId, row.accountId]); if (!r.length) throw new HttpError(400, "חשבון לא קיים"); }
}

type Handler = (c: { env: Env; req: Request; s: Session; p: string[] }) => Promise<Response>;
type Open = (c: { env: Env; req: Request; s: Session | null }) => Promise<Response>;

/* ───────── נתיבים פתוחים (לפני כניסה או כשהמסך נעול) ───────── */
const OPEN: Record<string, Open> = {
  "GET health": async ({ env }) => { await env.db.query("SELECT 1"); return json({ ok: true }); },
  "GET auth/status": async ({ env, s }) => {
    const o = await owner(env.db), pk = o ? await env.db.query("SELECT 1 FROM passkeys WHERE user_id = $1 LIMIT 1", [o.id]) : [];
    return json({ setup: !o, needsCode: !o && !!process.env.KIS_SETUP_CODE, passkey: pk.length > 0, signedIn: !!s, locked: !!s?.locked, demo: !!s?.is_demo, name: s?.name ?? null, push: pushReady() ? process.env.VAPID_PUBLIC_KEY : null });
  },
  "POST auth/setup": async ({ env, req }) => {
    await limit(env.db, `setup:${clientIp(req)}`, 10, 900);
    const b = parse(z.object({ name: z.string().trim().min(1).max(40), password: Password, code: z.string().max(200).optional() }), await readJson(req));
    if (process.env.KIS_SETUP_CODE ? !safeEqual(b.code ?? "", process.env.KIS_SETUP_CODE) : process.env.NODE_ENV === "production" && process.env.KIS_ALLOW_OPEN_SETUP !== "1") throw new HttpError(403, process.env.KIS_SETUP_CODE ? "קוד ההתקנה שגוי" : "חסר KIS_SETUP_CODE בהגדרות השרת");
    const hash = await hashPassword(b.password), id = newId();
    await env.db.tx(async (q) => {
      await q.query("LOCK TABLE users IN EXCLUSIVE MODE");
      if ((await q.query("SELECT 1 FROM users WHERE NOT is_demo")).length) throw new HttpError(409, "המערכת כבר הוגדרה");
      await q.query("INSERT INTO users (id, name, password_hash) VALUES ($1, $2, $3)", [id, b.name, hash]);
    });
    const codes = await env.db.asUser(id, async (q) => { await audit(q, id, "setup"); return recoveryCodes(q, id); });
    return json({ ok: true, codes }, 200, { "set-cookie": await openSession(env, req, id, 30) });
  },
  "POST auth/login": async ({ env, req }) => {
    await limit(env.db, `login:${clientIp(req)}`, 8, 900); await limit(env.db, "login:all", 40, 900);
    const { password } = parse(z.object({ password: z.string().max(200) }), await readJson(req)), o = await owner(env.db);
    if (!(await checkPassword(password, o?.password_hash ?? null)) || !o) { if (o) await env.db.asUser(o.id, (q) => audit(q, o.id, "login_failed", clientIp(req))); throw new HttpError(401, "הסיסמה שגויה"); }
    await env.db.asUser(o.id, (q) => audit(q, o.id, "login", "סיסמה"));
    return json({ ok: true }, 200, { "set-cookie": await openSession(env, req, o.id, 30) });
  },
  "POST auth/unlock": async ({ env, req, s }) => {
    if (!s) throw new HttpError(401, "צריך להתחבר מחדש", "auth");
    await limit(env.db, `unlock:${s.id}`, 8, 900);
    const { password } = parse(z.object({ password: z.string().max(200) }), await readJson(req)), o = await owner(env.db);
    if (!o || o.id !== s.user_id || !(await checkPassword(password, o.password_hash))) throw new HttpError(403, "הסיסמה שגויה");
    await env.db.query("UPDATE sessions SET locked = false, last_seen_at = $2 WHERE token_hash = $1", [s.token_hash, env.now().toISOString()]);
    return json({ ok: true });
  },
  "POST auth/recover": async ({ env, req }) => {
    await limit(env.db, `recover:${clientIp(req)}`, 5, 3600);
    const b = parse(z.object({ code: z.string().max(40), password: Password }), await readJson(req)), o = await owner(env.db);
    const hash = await hashPassword(b.password);
    const ok = !!o && await env.db.tx(async (q) => { const r = await q.query("UPDATE recovery_codes SET used_at = now() WHERE code_hash = $1 AND user_id = $2 AND used_at IS NULL RETURNING user_id", [keyedHash(b.code.trim().toUpperCase()), o.id]); if (!r.length) return false; await q.query("UPDATE users SET password_hash = $2 WHERE id = $1", [o.id, hash]); await q.query("DELETE FROM sessions WHERE user_id = $1", [o.id]); await audit(q, o.id, "recover"); return true; });
    if (!ok) throw new HttpError(401, "קוד השחזור שגוי או כבר נוצל");
    return json({ ok: true }, 200, { "set-cookie": await openSession(env, req, o!.id, 30) });
  },
  "POST auth/passkey/options": async ({ env, req }) => {
    await limit(env.db, `pk:${clientIp(req)}`, 40, 900);
    const o = await owner(env.db), keys = o ? await env.db.query<{ id: string; transports: string | null }>("SELECT id, transports FROM passkeys WHERE user_id = $1", [o.id]) : [];
    const opt = await generateAuthenticationOptions({ rpID: rp(req).rpID, userVerification: "required", allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports ? JSON.parse(k.transports) : undefined })) });
    const id = newId(); await env.db.query("DELETE FROM login_challenges WHERE expires_at < now()"); await env.db.query("INSERT INTO login_challenges (id, challenge, expires_at) VALUES ($1, $2, now() + interval '5 minutes')", [id, opt.challenge]);
    return json({ id, options: opt });
  },
  "POST auth/passkey/verify": async ({ env, req, s }) => {
    await limit(env.db, `pkv:${clientIp(req)}`, 30, 900);
    const b = await readJson(req), [ch] = await env.db.query<{ challenge: string }>("DELETE FROM login_challenges WHERE id = $1 AND expires_at > now() RETURNING challenge", [String(b.id)]);
    const resp = b.response as AuthenticationResponseJSON | undefined;
    const [k] = resp?.id ? await env.db.query<{ id: string; user_id: string; public_key: string; counter: number; transports: string | null }>("SELECT * FROM passkeys WHERE id = $1", [resp.id]) : [];
    if (!ch || !resp || !k) throw new HttpError(401, "האימות נכשל. נסה שוב");
    const v = await verifyAuthenticationResponse({ response: resp, expectedChallenge: ch.challenge, expectedOrigin: rp(req).origin, expectedRPID: rp(req).rpID, requireUserVerification: true, credential: { id: k.id, publicKey: new Uint8Array(Buffer.from(k.public_key, "base64url")), counter: Number(k.counter), transports: k.transports ? JSON.parse(k.transports) : undefined } }).catch(() => null);
    if (!v?.verified) throw new HttpError(401, "האימות נכשל. נסה שוב");
    await env.db.query("UPDATE passkeys SET counter = $2, last_used_at = now() WHERE id = $1", [k.id, v.authenticationInfo.newCounter]);
    if (s && s.user_id === k.user_id) { await env.db.query("UPDATE sessions SET locked = false, last_seen_at = $2 WHERE token_hash = $1", [s.token_hash, env.now().toISOString()]); return json({ ok: true }); }
    await env.db.asUser(k.user_id, (q) => audit(q, k.user_id, "login", "מפתח גישה"));
    return json({ ok: true }, 200, { "set-cookie": await openSession(env, req, k.user_id, 30) });
  },
  "POST auth/lock": async ({ env, s }) => { if (s && !s.is_demo) await env.db.query("UPDATE sessions SET locked = true WHERE token_hash = $1", [s.token_hash]); return json({ ok: true }); },
  "POST auth/logout": async ({ env, req, s }) => { if (s) { await env.db.query("DELETE FROM sessions WHERE token_hash = $1", [s.token_hash]); if (s.is_demo) await env.db.query("DELETE FROM users WHERE id = $1 AND is_demo", [s.user_id]); } return json({ ok: true }, 200, { "set-cookie": setCookie(req, "", 0) }); },
  /** דמו: משתמש זמני נפרד לגמרי, נמחק ביציאה או אחרי יממה */
  "POST demo": async ({ env, req, s }) => {
    if (s && !s.is_demo) throw new HttpError(409, "כדי לפתוח דמו צריך קודם להתנתק מהחשבון האמיתי");
    await limit(env.db, `demo:${clientIp(req)}`, 10, 3600); await env.db.query("DELETE FROM users WHERE is_demo AND created_at < now() - interval '1 day'");
    const id = `demo_${newId()}`, st = demoState(todayIL(env.now()), newId);
    await env.db.query("INSERT INTO users (id, name, is_demo, settings) VALUES ($1, 'דמו', true, $2)", [id, JSON.stringify(st.settings)]);
    await env.db.asUser(id, async (q) => { for (const c of COLLS) await insert(q, id, c, st[c] as never); });
    return json({ ok: true }, 200, { "set-cookie": await openSession(env, req, id, 1) });
  },
  /** קליטה מ-Shortcuts. האסימון מאפשר רק הוספת רישום אחד לכרטיס אחד, ולא קריאה של שום נתון. */
  "POST ingest/applepay": async ({ env, req }) => {
    await limit(env.db, `ingest:${clientIp(req)}`, 60, 600);
    const t = /^Bearer\s+(kis_[A-Za-z0-9_-]{30,})$/.exec(req.headers.get("authorization") ?? "")?.[1];
    const [k] = t ? await env.db.query<{ user_id: string; account_id: string; token_hash: string }>("SELECT user_id, account_id, token_hash FROM ingest_tokens WHERE token_hash = $1", [hashToken(t)]) : [];
    if (!k) return json({ ok: false, message: "כיס: המפתח לא תקף. צור מפתח חדש בהגדרות" }, 401);
    const type = req.headers.get("content-type") ?? "";
    const body = type.includes("json") ? await readJson(req, 10_000) : Object.fromEntries(new URLSearchParams((await req.text()).slice(0, 10_000)));
    const out = await mutate(env, k.user_id, async (q) => {
      const [acc] = (await list(q, k.user_id, "accounts") as unknown as AppState["accounts"]).filter((a) => a.id === k.account_id);
      if (!acc) return { error: "הכרטיס נמחק" };
      const r = applePayTx(body, acc, await list(q, k.user_id, "rules") as never, newId(), env.now());
      if ("error" in r) return r;
      // הפעלה כפולה של האוטומציה: אותו סכום ובית עסק תוך 90 שניות נרשם ומסומן לבדיקה, לא נזרק
      const recent = (await q.query("SELECT * FROM transactions WHERE user_id = $1 AND account_id = $2 AND source = 'applepay' AND created_at > $3", [k.user_id, acc.id, new Date(env.now().getTime() - 90_000).toISOString()])).map((x) => fromDb(k.user_id, "transactions", x) as unknown as Tx);
      const twin = recent.find((x) => x.amount === r.tx.amount && x.origAmount === r.tx.origAmount && normMerchant(x.merchant) === normMerchant(r.tx.merchant));
      if (twin) { r.tx.review = "התקבלה פעמיים מהאייפון בתוך 90 שניות"; r.tx.matchId = twin.id; }
      await insert(q, k.user_id, "transactions", [r.tx as never]); await q.query("UPDATE ingest_tokens SET last_used_at = $2 WHERE token_hash = $1", [k.token_hash, env.now().toISOString()]);
      return { message: r.message };
    });
    return "error" in out ? json({ ok: false, message: `כיס: ${out.error}` }, 422) : json({ ok: true, message: out.message });
  },
  /** משימה יומית: סנכרון ודחיפת התראות */
  "GET cron": async ({ env, req }) => {
    const sec = process.env.CRON_SECRET;
    if (!sec || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${sec}`)) throw new HttpError(401, "אין הרשאה");
    const conns = await env.db.query<{ id: string; user_id: string }>("SELECT c.id, c.user_id FROM connections c JOIN users u ON u.id = c.user_id WHERE NOT u.is_demo");
    let synced = 0, failed = 0, pushed = 0;
    for (const c of conns) try { await runSync(env.db, c.user_id, c.id, env.now()); synced++; } catch { failed++; }
    for (const u of await env.db.query<{ id: string }>("SELECT id FROM users WHERE NOT is_demo")) pushed += await pushNewAlerts(env.db, u.id, env.now());
    return json({ ok: failed === 0, synced, failed, pushed });
  },
};

/* ───────── נתיבים למשתמש מחובר ולא נעול ───────── */
const importZod = z.object({
  profile: z.enum(["mizrahi", "cal", "max", "generic"]), fileName: z.string().max(200),
  rows: z.array(z.object({
    line: z.number().int(), sheet: z.string().max(80), accountId: z.string().max(80), date: z.string().refine(isDay), postingDate: z.string().refine(isDay).nullable(), billingDate: z.string().refine(isDay).nullable(), merchant: z.string().min(1).max(200),
    amount: z.number().int(), balance: z.number().int().nullable(), origAmount: z.number().int().nullable(), origCurrency: z.string().regex(/^[A-Z]{3}$/).nullable(), last4: z.string().regex(/^\d{4}$/).nullable(), reference: z.string().max(80).nullable(), note: z.string().max(500).nullable(),
    instNo: z.number().int().min(1).max(120).nullable(), instTotal: z.number().int().min(1).max(120).nullable(), pending: z.boolean(), cancelled: z.boolean(),
  }).strict()).min(1).max(20_000),
  /** החלטות ידניות לפי אינדקס שורה */
  overrides: z.record(z.string().regex(/^\d+$/), z.enum(["new", "merge", "skip"])), statedTotals: z.array(z.object({ billingDate: z.string().refine(isDay).nullable(), last4: z.string().nullable(), amount: z.number().int() })).max(200),
}).strict();
export function applyOverrides(plan: Planned[], o: Record<string, "new" | "merge" | "skip">): Planned[] {
  return plan.map((p, i) => { const x = o[String(i)]; return !x ? p : x === "merge" && !p.matchId ? p : { ...p, decision: x, matchId: x === "merge" ? p.matchId : null }; });
}
async function verifyPassword(env: Env, s: Session, password: unknown) {
  if (s.is_demo) return;
  await limit(env.db, `verify:${s.user_id}`, 8, 900); const o = await owner(env.db);
  if (!o || o.id !== s.user_id || !(await checkPassword(String(password ?? ""), o.password_hash))) throw new HttpError(403, "הסיסמה שגויה");
}
const noDemo = (s: Session) => { if (s.is_demo) throw new HttpError(403, "לא זמין במצב דמו"); };

const ROUTES: [string, RegExp, Handler][] = [
  ["GET", /^state$/, async ({ env, req, s }) => {
    const known = req.headers.get("if-none-match");
    if (known && known === `"${s.version}"`) return new Response(null, { status: 304 });
    const st = await env.db.asUser(s.user_id, (q) => loadState(q, s.user_id));
    return json(st, 200, { etag: `"${st.version}"` });
  }],
  ["PATCH", /^settings$/, async ({ env, req, s }) => { const b = parse(settingsZod, await readJson(req)); await mutate(env, s.user_id, (q) => q.query("UPDATE users SET settings = settings || $2::jsonb WHERE id = $1", [s.user_id, JSON.stringify(b)])); return json({ ok: true }); }],
  ["POST", /^c\/(\w+)$/, async ({ env, req, s, p }) => {
    const c = p[0] as Coll; if (!COLLS.includes(c) || c === "imports") throw new HttpError(404, "לא נמצא");
    const raw = await readJson(req), { id: wanted, ...rest } = raw, row = parse(zodOf(c), rest) as Record<string, unknown>;
    if ((c === "transactions" || c === "snapshots") && (row.source !== "manual" || row.importId !== null)) throw new HttpError(400, "רישום ידני בלבד");
    const id = typeof wanted === "string" && /^[\w:.\-|\u0590-\u05ff ]{1,300}$/.test(wanted) ? wanted : newId();
    await mutate(env, s.user_id, async (q) => {
      await checkRefs(q, s.user_id, c, row);
      // מזהה שנוצר במכשיר לא מקוון: שליחה חוזרת אינה יוצרת כפילות
      if ((await q.query(`SELECT 1 FROM ${TABLES[c].table} WHERE user_id = $1 AND id = $2`, [s.user_id, id])).length) { if (c === "alertStates") await update(q, s.user_id, c, id, row); return; }
      if (c === "budgets") await q.query("DELETE FROM budgets WHERE user_id = $1 AND category_id = $2", [s.user_id, row.categoryId]);
      await insert(q, s.user_id, c, [{ ...row, id, createdAt: env.now().toISOString() }]);
    });
    return json({ id });
  }],
  ["PATCH", /^c\/(\w+)\/(.+)$/, async ({ env, req, s, p }) => {
    const c = p[0] as Coll; if (!COLLS.includes(c) || c === "imports") throw new HttpError(404, "לא נמצא");
    const row = parse(zodOf(c).partial(), await readJson(req)) as Record<string, unknown>;
    if (c === "transactions") for (const k of ["source", "importId", "externalId"]) delete row[k];
    if (!(await mutate(env, s.user_id, async (q) => { await checkRefs(q, s.user_id, c, row); return update(q, s.user_id, c, p[1], row); }))) throw new HttpError(404, "הרשומה לא נמצאה");
    return json({ ok: true });
  }],
  ["DELETE", /^c\/(\w+)\/(.+)$/, async ({ env, s, p }) => {
    const c = p[0] as Coll; if (!COLLS.includes(c) || c === "imports") throw new HttpError(404, "לא נמצא");
    await mutate(env, s.user_id, async (q) => { await remove(q, s.user_id, c, p[1]); if (c === "accounts") { await q.query("DELETE FROM ingest_tokens WHERE user_id = $1 AND account_id = $2", [s.user_id, p[1]]); await audit(q, s.user_id, "account_removed"); } if (c === "categories") { await q.query("UPDATE transactions SET category_id = 'other' WHERE user_id = $1 AND category_id = $2", [s.user_id, p[1]]); await q.query("DELETE FROM rules WHERE user_id = $1 AND category_id = $2", [s.user_id, p[1]]); await q.query("DELETE FROM budgets WHERE user_id = $1 AND category_id = $2", [s.user_id, p[1]]); } });
    return json({ ok: true });
  }],
  /** תיקון קטגוריה: המערכת לומדת, ומעדכנת גם עסקאות עבר שלא תוקנו ידנית */
  ["POST", /^learn$/, async ({ env, req, s }) => {
    const b = parse(z.object({ txId: z.string(), categoryId: z.string().max(80), all: z.boolean() }), await readJson(req));
    const n = await mutate(env, s.user_id, async (q) => {
      const txs = await list(q, s.user_id, "transactions") as unknown as Tx[], t = txs.find((x) => x.id === b.txId);
      if (!t) throw new HttpError(404, "העסקה לא נמצאה");
      await update(q, s.user_id, "transactions", t.id, { categoryId: b.categoryId, categorySource: "manual" });
      const key = normMerchant(t.merchant);
      if (!b.all || !key) return 1;
      const rules = await list(q, s.user_id, "rules") as unknown as AppState["rules"], old = rules.find((r) => r.matchType === "exact" && normMerchant(r.pattern) === key);
      if (old) await update(q, s.user_id, "rules", old.id, { categoryId: b.categoryId }); else await insert(q, s.user_id, "rules", [{ id: newId(), pattern: t.merchant, matchType: "exact", categoryId: b.categoryId, kind: null, learned: true }]);
      let k = 1; for (const x of txs) if (x.id !== t.id && x.categorySource !== "manual" && normMerchant(x.merchant) === key) { await update(q, s.user_id, "transactions", x.id, { categoryId: b.categoryId, categorySource: "rule" }); k++; }
      return k;
    });
    return json({ updated: n });
  }],
  /** הפעלת הכללים מחדש על כל מה שלא תוקן ידנית */
  ["POST", /^rules\/apply$/, async ({ env, s }) => {
    const n = await mutate(env, s.user_id, async (q) => { const st = await loadState(q, s.user_id), ac = new Map(st.accounts.map((a) => [a.id, a])); let k = 0; for (const t of st.transactions) { if (t.categorySource === "manual") continue; const c = classify(t.merchant, t.amount, ac.get(t.accountId)?.type ?? "card", st.rules); if (c.source === "rule" && (c.categoryId !== t.categoryId || c.kind !== t.kind)) { await update(q, s.user_id, "transactions", t.id, { categoryId: c.categoryId, kind: c.kind, categorySource: "rule" }); k++; } } return k; });
    return json({ updated: n });
  }],
  ["POST", /^import$/, async ({ env, req, s }) => {
    const b = parse(importZod, await readJson(req, 12_000_000)), now = env.now(), id = newId();
    const r = await mutate(env, s.user_id, async (q) => {
      const st = await loadState(q, s.user_id); if (b.rows.some((x) => !st.accounts.some((a) => a.id === x.accountId))) throw new HttpError(400, "חשבון לא קיים");
      const plan = applyOverrides(planImport(b.rows as InRow[], st), b.overrides), c = commitPlan(plan, st, { importId: id, now: now.toISOString(), source: "import", id: newId, today: todayIL(now), statedTotals: b.statedTotals });
      await insert(q, s.user_id, "imports", [{ id, profile: b.profile, fileName: b.fileName, rowCount: b.rows.length, ...c.counts, report: c.report, undo: { merged: c.before }, undoneAt: null, createdAt: now.toISOString() }]);
      await insert(q, s.user_id, "transactions", c.insert as never); for (const t of c.update) { const { id: tid, createdAt, ...rest } = t; void createdAt; await update(q, s.user_id, "transactions", tid, rest as never); }
      await insert(q, s.user_id, "snapshots", c.snapshots as never); await audit(q, s.user_id, "import", `${b.rows.length} שורות, נוספו ${c.counts.added}`);
      return { id, counts: c.counts, report: c.report };
    });
    return json(r);
  }],
  ["POST", /^import\/([\w-]+)\/undo$/, async ({ env, s, p }) => {
    await mutate(env, s.user_id, async (q) => {
      const im = (await list(q, s.user_id, "imports") as unknown as AppState["imports"]).find((i) => i.id === p[0]);
      if (!im || im.undoneAt) throw new HttpError(404, "אין מה לבטל");
      if (!im.undo && im.merged > 0) throw new HttpError(409, "פרטי הביטול לא נשמרו בגיבוי שממנו שוחזרו הנתונים");
      for (const t of ((im.undo as UndoData | null)?.merged ?? [])) { const { id, createdAt, ...rest } = t; void createdAt; await update(q, s.user_id, "transactions", id, rest as never); }
      await q.query("DELETE FROM transactions WHERE user_id = $1 AND import_id = $2", [s.user_id, im.id]); await q.query("DELETE FROM balance_snapshots WHERE user_id = $1 AND import_id = $2", [s.user_id, im.id]);
      await update(q, s.user_id, "imports", im.id, { undoneAt: env.now().toISOString() }); await audit(q, s.user_id, "import_undo", `${im.added} תנועות הוסרו`);
    });
    return json({ ok: true });
  }],
  /** הכרעה בהתאמה לא ודאית */
  ["POST", /^review\/([\w-]+)$/, async ({ env, req, s, p }) => {
    const { action } = parse(z.object({ action: z.enum(["same", "different"]) }), await readJson(req));
    await mutate(env, s.user_id, async (q) => {
      const txs = await list(q, s.user_id, "transactions") as unknown as Tx[], t = txs.find((x) => x.id === p[0]); if (!t) throw new HttpError(404, "העסקה לא נמצאה");
      const old = t.matchId ? txs.find((x) => x.id === t.matchId) : null;
      if (action === "same" && old) { await update(q, s.user_id, "transactions", old.id, { status: "cancelled", note: [old.note, "אוחדה עם רישום אחר"].filter(Boolean).join(" · ") }); if (old.categorySource === "manual") await update(q, s.user_id, "transactions", t.id, { categoryId: old.categoryId, categorySource: "manual" }); }
      await update(q, s.user_id, "transactions", t.id, { review: null, matchId: null });
    });
    return json({ ok: true });
  }],
  ["POST", /^connections\/financy$/, async ({ env, req, s }) => {
    noDemo(s); await limit(env.db, `conn:${s.user_id}`, 10, 900); const f = z.string().trim().min(1).max(500), c = parse(z.object({ clientId: f, clientSecret: f, userId: f }).strict(), await readJson(req));
    try { await getToken(c); } catch (e) { throw new HttpError(502, e instanceof SyncError ? e.message : "החיבור נכשל", "sync"); } // נשמר רק אחרי אימות אמיתי
    const id = newId(); await mutate(env, s.user_id, async (q) => { await q.query("DELETE FROM connections WHERE user_id = $1 AND provider = 'financy'", [s.user_id]); await q.query("INSERT INTO connections (id, user_id, provider, secret_enc) VALUES ($1, $2, 'financy', $3)", [id, s.user_id, encrypt(s.user_id, "connections.secret", JSON.stringify(c))]); await audit(q, s.user_id, "connection_added", "Financy"); });
    return json({ id });
  }],
  ["POST", /^connections\/([\w-]+)\/sync$/, async ({ env, s, p }) => { noDemo(s); await limit(env.db, `sync:${s.user_id}`, 12, 3600); try { return json(await runSync(env.db, s.user_id, p[0], env.now())); } catch (e) { throw new HttpError(502, e instanceof Error ? e.message : "הסנכרון נכשל", "sync"); } }],
  ["DELETE", /^connections\/([\w-]+)$/, async ({ env, s, p }) => { await mutate(env, s.user_id, async (q) => { await q.query("DELETE FROM connections WHERE user_id = $1 AND id = $2", [s.user_id, p[0]]); await audit(q, s.user_id, "connection_removed"); }); return json({ ok: true }); }],
  ["POST", /^tokens$/, async ({ env, req, s }) => {
    noDemo(s); const b = parse(z.object({ accountId: z.string(), label: z.string().trim().min(1).max(60) }), await readJson(req)), t = `kis_${token(32)}`;
    await mutate(env, s.user_id, async (q) => { await checkRefs(q, s.user_id, "transactions", b); await q.query("INSERT INTO ingest_tokens (token_hash, id, user_id, account_id, label) VALUES ($1, $2, $3, $4, $5)", [hashToken(t), newId(), s.user_id, b.accountId, b.label]); await audit(q, s.user_id, "token_created", b.label); });
    return json({ token: t, url: `${origin(req)}/api/ingest/applepay` });
  }],
  ["DELETE", /^tokens\/([\w-]+)$/, async ({ env, s, p }) => { await mutate(env, s.user_id, async (q) => { await q.query("DELETE FROM ingest_tokens WHERE user_id = $1 AND id = $2", [s.user_id, p[0]]); await audit(q, s.user_id, "token_revoked"); }); return json({ ok: true }); }],
  ["POST", /^push\/subscribe$/, async ({ env, req, s }) => { noDemo(s); const b = await readJson(req, 5_000); if (!pushReady()) throw new HttpError(503, "התראות דחיפה לא הוגדרו בשרת"); if (!validSubscription(b)) throw new HttpError(400, "מנוי דחיפה לא תקין"); await saveSubscription(env.db, s.user_id, b); return json({ ok: true }); }],
  ["POST", /^push\/test$/, async ({ env, s }) => { noDemo(s); return json({ sent: await sendPush(env.db, s.user_id, { title: "כיס", body: "ההתראות פועלות", tag: "test" }) }); }],
  ["DELETE", /^push$/, async ({ env, s }) => { await env.db.asUser(s.user_id, (q) => q.query("DELETE FROM push_subscriptions WHERE user_id = $1", [s.user_id])); return json({ ok: true }); }],
  ["GET", /^security$/, async ({ env, s }) => {
    const sessions = (await env.db.query<Record<string, unknown>>("SELECT id, user_agent, created_at, last_seen_at FROM sessions WHERE user_id = $1 ORDER BY last_seen_at DESC", [s.user_id])).map((x) => ({ ...x, current: x.id === s.id }));
    return env.db.asUser(s.user_id, async (q) => json({
      sessions, passkeys: await q.query("SELECT id, label, created_at, last_used_at FROM passkeys WHERE user_id = $1 ORDER BY created_at", [s.user_id]), audit: await q.query("SELECT action, detail, created_at FROM audit_log WHERE user_id = $1 ORDER BY id DESC LIMIT 100", [s.user_id]),
      codesLeft: Number((await q.query<{ n: number }>("SELECT count(*)::int AS n FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL", [s.user_id]))[0].n),
    }));
  }],
  ["DELETE", /^sessions\/([\w-]+)$/, async ({ env, s, p }) => { await env.db.query("DELETE FROM sessions WHERE user_id = $1 AND id = $2", [s.user_id, p[0]]); await env.db.asUser(s.user_id, (q) => audit(q, s.user_id, "session_revoked")); return json({ ok: true }); }],
  ["POST", /^auth\/password$/, async ({ env, req, s }) => { noDemo(s); const b = await readJson(req); await verifyPassword(env, s, b.current); const h = await hashPassword(parse(Password, b.next)); await env.db.asUser(s.user_id, async (q) => { await q.query("UPDATE users SET password_hash = $2 WHERE id = $1", [s.user_id, h]); await audit(q, s.user_id, "password_changed"); }); await env.db.query("DELETE FROM sessions WHERE user_id = $1 AND id <> $2", [s.user_id, s.id]); return json({ ok: true }); }],
  ["POST", /^auth\/codes$/, async ({ env, req, s }) => { noDemo(s); await verifyPassword(env, s, (await readJson(req)).password); return json({ codes: await env.db.asUser(s.user_id, async (q) => { await audit(q, s.user_id, "codes_regenerated"); return recoveryCodes(q, s.user_id); }) }); }],
  ["POST", /^auth\/passkey\/register-options$/, async ({ env, req, s }) => {
    noDemo(s); await verifyPassword(env, s, (await readJson(req)).password);
    const keys = await env.db.query<{ id: string }>("SELECT id FROM passkeys WHERE user_id = $1", [s.user_id]);
    const o = await generateRegistrationOptions({ rpName: "כיס", rpID: rp(req).rpID, userName: s.name, userID: new Uint8Array(Buffer.from(s.user_id)), attestationType: "none", excludeCredentials: keys, authenticatorSelection: { residentKey: "preferred", userVerification: "required" } });
    await env.db.query("UPDATE sessions SET challenge = $2 WHERE token_hash = $1", [s.token_hash, o.challenge]); return json(o);
  }],
  ["POST", /^auth\/passkey\/register$/, async ({ env, req, s }) => {
    noDemo(s); const b = await readJson(req); if (!s.challenge) throw new HttpError(400, "הבקשה פגה. נסה שוב");
    await env.db.query("UPDATE sessions SET challenge = NULL WHERE token_hash = $1", [s.token_hash]);
    const v = await verifyRegistrationResponse({ response: b.response as RegistrationResponseJSON, expectedChallenge: s.challenge, expectedOrigin: rp(req).origin, expectedRPID: rp(req).rpID, requireUserVerification: true }).catch(() => null);
    if (!v?.verified) throw new HttpError(400, "רישום מפתח הגישה נכשל"); const c = v.registrationInfo.credential;
    await env.db.asUser(s.user_id, async (q) => { await q.query("INSERT INTO passkeys (id, user_id, public_key, counter, transports, label) VALUES ($1, $2, $3, $4, $5, $6)", [c.id, s.user_id, b64(c.publicKey), c.counter, c.transports ? JSON.stringify(c.transports) : null, String(b.label ?? "מכשיר").slice(0, 60)]); await audit(q, s.user_id, "passkey_added"); });
    return json({ ok: true });
  }],
  ["DELETE", /^passkeys\/([\w-]+)$/, async ({ env, s, p }) => { await env.db.asUser(s.user_id, async (q) => { await q.query("DELETE FROM passkeys WHERE user_id = $1 AND id = $2", [s.user_id, p[0]]); await audit(q, s.user_id, "passkey_removed"); }); return json({ ok: true }); }],
  ["POST", /^export$/, async ({ env, req, s }) => { await verifyPassword(env, s, (await readJson(req)).password); const st = await env.db.asUser(s.user_id, async (q) => { await audit(q, s.user_id, "export"); return loadState(q, s.user_id); }); return json({ app: "kis", format: 1, exportedAt: env.now().toISOString(), settings: st.settings, ...Object.fromEntries(COLLS.map((c) => [c, st[c]])) }); }],
  ["POST", /^restore$/, async ({ env, req, s }) => {
    noDemo(s); const b = await readJson(req, 40_000_000); await verifyPassword(env, s, b.password); const d = (b.data ?? {}) as Record<string, unknown>;
    if (d.app !== "kis" || d.format !== 1) throw new HttpError(400, "זה לא קובץ גיבוי של כיס");
    const settings = parse(settingsZod, d.settings ?? {}), data = Object.fromEntries(COLLS.map((c) => [c, parse(z.array(zodOf(c).extend({ id: z.string().min(1).max(300), createdAt: z.string() })), d[c] ?? [])])) as Record<Coll, Record<string, unknown>[]>;
    await mutate(env, s.user_id, async (q) => { for (const c of [...COLLS].reverse()) await q.query(`DELETE FROM ${TABLES[c].table} WHERE user_id = $1`, [s.user_id]); for (const c of COLLS) await insert(q, s.user_id, c, data[c]); await q.query("UPDATE users SET settings = $2 WHERE id = $1", [s.user_id, JSON.stringify(settings)]); await audit(q, s.user_id, "restore", `${data.transactions.length} תנועות`); });
    return json({ ok: true });
  }],
  ["POST", /^wipe$/, async ({ env, req, s }) => {
    const b = await readJson(req); await verifyPassword(env, s, b.password); if (b.confirm !== "מחק") throw new HttpError(400, "צריך להקליד: מחק");
    if (b.scope === "account") { await env.db.query("DELETE FROM users WHERE id = $1", [s.user_id]); return json({ ok: true, gone: true }, 200, { "set-cookie": setCookie(req, "", 0) }); }
    await mutate(env, s.user_id, async (q) => { for (const c of [...COLLS].reverse()) await q.query(`DELETE FROM ${TABLES[c].table} WHERE user_id = $1`, [s.user_id]); for (const t of ["connections", "ingest_tokens"]) await q.query(`DELETE FROM ${t} WHERE user_id = $1`, [s.user_id]); await q.query("UPDATE users SET settings = '{}' WHERE id = $1", [s.user_id]); await audit(q, s.user_id, "data_deleted"); });
    return json({ ok: true });
  }],
];

export function createApp(getEnv: () => Promise<Env>) {
  return async function handle(req: Request): Promise<Response> {
    try {
      const env = await getEnv(), path = decodeURIComponent(new URL(req.url).pathname).replace(/^\/api\//, "").replace(/\/$/, "");
      const ingest = path === "ingest/applepay";
      if (req.method !== "GET" && !ingest) {
        // הגנת CSRF: בנוסף ל-SameSite=Strict, רק בקשה מאותו מקור מתקבלת
        const o = req.headers.get("origin"); if (o ? o !== origin(req) : req.headers.get("sec-fetch-site") !== "same-origin") throw new HttpError(403, "מקור הבקשה לא מורשה");
      }
      const s = ingest ? null : await session(env, req), open = OPEN[`${req.method} ${path}`];
      if (open) return await open({ env, req, s });
      for (const [m, re, h] of ROUTES) { const x = m === req.method ? re.exec(path) : null; if (!x) continue; if (!s) throw new HttpError(401, "צריך להתחבר", "auth"); if (s.locked) throw new HttpError(423, "המסך נעול", "locked"); return await h({ env, req, s, p: x.slice(1) }); }
      throw new HttpError(404, "לא נמצא");
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status);
      console.error("api error", e instanceof Error ? `${e.name}: ${e.message.slice(0, 200)}` : "unknown"); // בלי תוכן פיננסי ביומן
      return json({ error: "שגיאה בשרת. הנתונים לא השתנו" }, 500);
    }
  };
}
export const handler = createApp(async () => ({ db: await getDb(), now: () => new Date() }));
