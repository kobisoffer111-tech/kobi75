/** כל הסכומים במערכת הם מספרים שלמים באגורות. אין חישובי נקודה צפה על סכומי כסף. */
export type Agorot = number;

export function assertAgorot(n: number): Agorot {
  if (!Number.isSafeInteger(n)) throw new Error("סכום חייב להיות מספר שלם של אגורות");
  return n;
}

/**
 * ממיר טקסט או מספר לאגורות באמצעות פעולות על מחרוזת בלבד.
 * מחזיר null כשאי אפשר לפרש את הערך בוודאות.
 */
export function parseMoney(input: unknown): Agorot | null {
  if (input === null || input === undefined || input === "") return null;
  let s: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || Math.abs(input) > 1e11) return null;
    s = input.toFixed(4);
    // מספר מאקסל: עיגול לאגורה הקרובה דרך מחרוזת
    const m = /^(-?)(\d+)\.(\d{2})(\d{2})$/.exec(s);
    if (!m) return null;
    let v = Number(m[2]) * 100 + Number(m[3]);
    if (Number(m[4]) >= 50) v += 1;
    return m[1] && v !== 0 ? -v : v;
  }
  s = String(input)
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[\u2212\u2013]/g, "-")
    .replace(/₪|ש"ח|ש״ח|שח|ILS|NIS|\$|USD|€|EUR|£|GBP|[\s\u00a0]/gi, "");
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith("-") || s.endsWith("-")) { neg = !neg; s = s.replace(/^-|-$/g, ""); }
  else if (s.startsWith("+")) s = s.slice(1);
  if (/,\d{1,2}$/.test(s) && !s.includes(".")) s = s.replace(/,(\d{1,2})$/, ".$1"); // פסיק עשרוני
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  if (/,/.test(s)) {
    if (!/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return null;
    s = s.replace(/,/g, "");
  }
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  const whole = Number(m[1] || "0");
  const frac = (m[2] || "").padEnd(3, "0");
  let v = whole * 100 + Number(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) v += 1;
  if (!Number.isSafeInteger(v)) return null;
  return neg && v !== 0 ? -v : v;
}

function group(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatMoney(a: Agorot, o: { sign?: boolean; round?: boolean; symbol?: boolean } = {}): string {
  const abs = Math.abs(a);
  const shekels = Math.trunc(abs / 100);
  const ag = abs % 100;
  const showAg = o.round ? false : ag !== 0 || o.round === false;
  const body = showAg ? `${group(shekels)}.${String(ag).padStart(2, "0")}` : group(o.round && ag >= 50 ? shekels + 1 : shekels);
  const sign = a < 0 ? "-" : o.sign && a > 0 ? "+" : "";
  // LRM שומר על סימן המינוס משמאל למספר בתוך טקסט עברי
  return `\u200e${sign}${o.symbol === false ? "" : "₪"}${body}\u200e`;
}

export const sum = (xs: Iterable<number>): Agorot => {
  let t = 0;
  for (const x of xs) t += x;
  return assertAgorot(t);
};

/** חלוקה שלמה: היתרה נכנסת לתשלום הראשון, כמקובל בישראל, והסכום הכולל נשמר עד האגורה. */
export function splitInstallments(total: Agorot, n: number): Agorot[] {
  if (!Number.isInteger(n) || n < 1) throw new Error("מספר תשלומים לא תקין");
  const base = Math.trunc(total / n);
  const out = Array<number>(n).fill(base);
  out[0] = total - base * (n - 1);
  return out;
}

/** חלק יחסי בנקודות בסיס (1% = 100) עם עיגול לשלם. */
export const mulBps = (a: Agorot, bps: number): Agorot => Math.round((a * bps) / 10_000);
/** יחס כאחוז שלם. */
export const pct = (part: number, whole: number): number => (whole === 0 ? 0 : Math.round((part * 100) / whole));
/** חלוקה כלפי מטה, למשל קצבה יומית: לעולם לא מבטיחים יותר ממה שיש. */
export const floorDiv = (a: Agorot, n: number): Agorot => (n <= 0 ? 0 : Math.floor(a / n));
/** חלוקה כלפי מעלה, למשל הפקדה נדרשת ליעד. */
export const ceilDiv = (a: Agorot, n: number): Agorot => (n <= 0 ? a : Math.ceil(a / n));
