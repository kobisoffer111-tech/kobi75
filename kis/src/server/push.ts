import { computeAlerts, visibleAlerts } from "../lib/engine/alerts";
import { makeCtx, overview } from "../lib/engine/core";
import { todayIL } from "../lib/dates";
import { decrypt, encrypt, keyedHash } from "./crypto";
import type { Db } from "./db";
import { insert, loadState, update } from "./store";

export const pushReady = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
/** רק שירותי הדחיפה המוכרים, כדי שהשרת לא ישמש לשליחת בקשות לכתובות שרירותיות */
const HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
export function validSubscription(s: unknown): s is { endpoint: string; keys: { p256dh: string; auth: string } } {
  try { const x = s as { endpoint: string; keys: Record<string, string> }; const u = new URL(x.endpoint); return u.protocol === "https:" && HOSTS.some((h) => h.test(u.hostname)) && typeof x.keys.p256dh === "string" && typeof x.keys.auth === "string"; } catch { return false; }
}
export async function saveSubscription(db: Db, userId: string, s: { endpoint: string }) {
  const h = keyedHash(s.endpoint);
  await db.asUser(userId, (q) => q.query("INSERT INTO push_subscriptions (endpoint_hash, user_id, subscription_enc) VALUES ($1, $2, $3) ON CONFLICT (endpoint_hash) DO UPDATE SET subscription_enc = excluded.subscription_enc", [h, userId, encrypt(userId, "push", JSON.stringify(s))]));
}
export async function sendPush(db: Db, userId: string, payload: { title: string; body: string; tag: string }): Promise<number> {
  if (!pushReady()) return 0;
  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  const subs = await db.asUser(userId, (q) => q.query<{ endpoint_hash: string; subscription_enc: string }>("SELECT endpoint_hash, subscription_enc FROM push_subscriptions WHERE user_id = $1", [userId]));
  let ok = 0;
  for (const s of subs) try { await webpush.sendNotification(JSON.parse(decrypt(userId, "push", s.subscription_enc)), JSON.stringify(payload), { TTL: 86_400, timeout: 10_000 }); ok++; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await db.asUser(userId, (q) => q.query("DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint_hash = $2", [userId, s.endpoint_hash])); }
  return ok;
}
/** שולח רק התראות חדשות, וכברירת מחדל בלי סכומים על מסך הנעילה */
export async function pushNewAlerts(db: Db, userId: string, now = new Date()): Promise<number> {
  const st = await db.asUser(userId, (q) => loadState(q, userId)), ctx = makeCtx(st, todayIL(now));
  if (st.demo || !st.settings.onboarded) return 0;
  const states = new Map(st.alertStates.map((a) => [a.id, a]));
  const fresh = visibleAlerts(ctx, computeAlerts(ctx, overview(ctx))).filter((a) => !a.read && a.tone !== "good" && !states.get(a.id)?.pushedAt).slice(0, 5);
  if (!fresh.length) return 0;
  const strip = (s: string) => s.replace(/\u200e?-?₪[\d,.]+\u200e?/g, "•••");
  const n = await sendPush(db, userId, fresh.length === 1 ? { title: st.settings.pushDetails ? fresh[0].title : strip(fresh[0].title), body: st.settings.pushDetails ? fresh[0].body : "הפרטים מחכים באפליקציה", tag: fresh[0].id } : { title: `${fresh.length} עדכונים חדשים בכיס`, body: fresh.map((a) => (st.settings.pushDetails ? a.title : strip(a.title))).join(" · ").slice(0, 160), tag: "kis" });
  if (n) await db.asUser(userId, async (q) => { for (const a of fresh) { const s = states.get(a.id); if (s) await update(q, userId, "alertStates", a.id, { pushedAt: now.toISOString() }); else await insert(q, userId, "alertStates", [{ id: a.id, readAt: null, dismissedAt: null, pushedAt: now.toISOString() }]); } });
  return n;
}
