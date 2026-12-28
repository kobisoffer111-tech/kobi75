import { PREVIEW } from "./backend";
import { categoryMap } from "../lib/categories";
import { INSTITUTIONS, KIND_LABELS, STATUS_LABELS, type AppState } from "../lib/types";
/** גיבוי מוצפן בדפדפן: PBKDF2-SHA256 (600,000 סבבים) ו-AES-256-GCM. הסיסמה לא נשלחת לשרת. */
const ITER = 600_000, b64 = (b: ArrayBuffer | Uint8Array) => { const u = new Uint8Array(b as ArrayBuffer); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, un = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function key(pw: string, salt: Uint8Array<ArrayBuffer>, iterations: number) { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]); return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); }
export async function encryptBackup(data: unknown, pw: string): Promise<string> { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)); return JSON.stringify({ app: "kis-backup", v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(pw, salt, ITER), new TextEncoder().encode(JSON.stringify(data)))) }); }
export async function decryptBackup(text: string, pw: string): Promise<unknown> {
  let f: { app: string; iter: number; salt: string; iv: string; data: string }; try { f = JSON.parse(text); } catch { throw new Error("זה לא קובץ גיבוי של כיס"); }
  if (f.app !== "kis-backup" || !(f.iter >= 100_000 && f.iter <= 5_000_000)) throw new Error("זה לא קובץ גיבוי של כיס");
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un(f.iv) }, await key(pw, un(f.salt), f.iter), un(f.data)))); } catch { throw new Error("סיסמת הגיבוי שגויה או שהקובץ פגום"); }
}
export function toCsv(s: AppState): string {
  const cats = categoryMap(s.categories), acc = new Map(s.accounts.map((a) => [a.id, a]));
  // תא שמתחיל בסימן נוסחה מקבל גרש, כדי שאקסל לא יריץ טקסט שהגיע מבית עסק
  const q = (v: unknown) => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; }, m = (n: number | null) => (n === null ? "" : `${n < 0 ? "-" : ""}${Math.floor(Math.abs(n) / 100)}.${String(Math.abs(n) % 100).padStart(2, "0")}`);
  const head = ["תאריך עסקה", "תאריך ערך", "תאריך חיוב", "בית עסק", "סכום", "סכום מקורי", "מטבע", "קטגוריה", "סוג", "מצב", "חשבון", "מוסד", "תשלום", "מתוך", "הערה"];
  return "\ufeff" + [head, ...[...s.transactions].sort((a, b) => (a.purchaseDate < b.purchaseDate ? 1 : -1)).map((t) => { const a = acc.get(t.accountId); return [t.purchaseDate, t.postingDate, t.billingDate, t.merchant, m(t.amount), m(t.origAmount), t.origCurrency ?? "ILS", cats.get(t.categoryId ?? "other")?.name, KIND_LABELS[t.kind], STATUS_LABELS[t.status], a?.name, a && INSTITUTIONS[a.institution], t.instNo, t.instTotal, t.note]; })].map((r) => r.map(q).join(",")).join("\r\n");
}
export async function saveFile(name: string, text: string, type: string) {
  if (PREVIEW) throw new Error("הורדת קבצים לא זמינה בתצוגה המקדימה. היא עובדת בגרסה המותקנת");
  const f = new File([text], name, { type });
  if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
  const u = URL.createObjectURL(f), a = document.createElement("a"); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10_000);
}
