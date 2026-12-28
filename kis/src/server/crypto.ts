import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

let master: Buffer | null = null;
export function masterKey(): Buffer {
  if (master) return master;
  const raw = process.env.KIS_ENCRYPTION_KEY;
  if (!raw) {
    if (process.env.NODE_ENV === "production") throw new Error("חסר KIS_ENCRYPTION_KEY. הרץ: npm run keys");
    return (master = createHash("sha256").update("kis-development-only").digest());
  }
  const b = Buffer.from(raw, "base64");
  if (b.length !== 32) throw new Error("KIS_ENCRYPTION_KEY חייב להיות 32 בתים ב-base64");
  return (master = b);
}
/** מפתח נפרד לכל משתמש, נגזר מהמפתח הראשי */
const cache = new Map<string, Buffer>();
const userKey = (userId: string) => { let k = cache.get(userId); if (!k) { k = Buffer.from(hkdfSync("sha256", masterKey(), "kis-v1", `user:${userId}`, 32)); if (cache.size > 100) cache.clear(); cache.set(userId, k); } return k; };

/** aad קושר את הערך המוצפן למשתמש ולעמודה, כך שהעתקה בין שורות או משתמשים נכשלת */
export function encrypt(userId: string, aad: string, plain: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", userKey(userId), iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url")}`;
}
export function decrypt(userId: string, aad: string, blob: string): string {
  if (!blob.startsWith("v1.")) throw new Error("פורמט הצפנה לא מוכר");
  const b = Buffer.from(blob.slice(3), "base64url"), d = createDecipheriv("aes-256-gcm", userKey(userId), b.subarray(0, 12));
  d.setAAD(Buffer.from(aad)); d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
export const token = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const newId = () => randomBytes(12).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const keyedHash = (t: string) => createHmac("sha256", masterKey()).update(t).digest("hex");
export const safeEqual = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const N = 1 << 15, R = 8, P = 3;
const derive = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize("NFKC"), salt, 32, { N, r: R, p: P, maxmem: 128 * N * R * 2 }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw: string) { const salt = randomBytes(16); return `scrypt.${salt.toString("base64url")}.${(await derive(pw, salt)).toString("base64url")}`; }
export async function checkPassword(pw: string, stored: string | null): Promise<boolean> {
  const [, s, h] = (stored ?? "scrypt.AAAAAAAAAAAAAAAAAAAAAA.AAAA").split(".");
  const k = await derive(pw, Buffer.from(s, "base64url")), e = Buffer.from(h, "base64url");
  return e.length === k.length && timingSafeEqual(e, k) && stored !== null;
}
