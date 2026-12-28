import { categoryMap, normMerchant } from "../categories";
import { addDays, addMonthsYm, dayInMonth, dayOf, longDay, monthName, monthOf, MONTHS_HE, monthStart, shortDay, weekStart, type Day } from "../dates";
import { formatMoney, mulBps, parseMoney, sum, type Agorot } from "../money";
import { avg, byCategory, byMerchant, matchesFilter, totalSpend, type Ctx, type Line, type Overview } from "./core";
import { categoryAverages, goalStatus, monthsToSave } from "./goals";

/** אטלס הוא מנוע כללים מקומי. שום נתון לא יוצא מהמכשיר ואין קריאה למודל שפה חיצוני. */
export interface Answer { title: string; text: string; lines?: Line[]; note?: string; txIds?: string[]; followUps?: string[] }

export const SUGGESTED = [
  "כמה כסף נשאר לי להוציא החודש?", "על מה אני מבזבז הכי הרבה כסף?", "איפה אני יכול לחסוך בלי לפגוע באיכות החיים?",
  "כמה הוצאתי על דלק החודש?", "כמה כסף יישאר לי אחרי חיובי האשראי?", "האם אני יכול להרשות לעצמי רכישה של 2,000 שקל?",
  "כמה זמן ייקח לי לחסוך 50,000 שקל?", "מה יקרה אם אצמצם את ההוצאות ב-15%?", "אילו מנויים כדאי לבדוק מחדש?", "האם ההוצאות שלי עלו ביחס לחודש הקודם?",
];

const WORDS: [RegExp, number][] = [[/חצי מיליון/, 500_000], [/מיליון/, 1_000_000], [/מאה אלף/, 100_000], [/חמישים אלף/, 50_000], [/עשרים אלף/, 20_000], [/עשרת אלפים/, 10_000], [/חמשת אלפים/, 5_000], [/שלושת אלפים/, 3_000], [/אלפיים/, 2_000], [/אלף/, 1_000], [/חמש מאות/, 500], [/מאתיים/, 200], [/מאה/, 100]];
export function findAmount(q: string): Agorot | null {
  const m = /(\d[\d,]*(?:\.\d+)?)\s*(אלף|אלפים|k|מיליון)?(?!\s*(?:%|אחוז|חודש|שנ|ימים|\d))/i.exec(q.replace(/\d[\d,.]*\s*(%|אחוז)/g, " "));
  if (m) { const v = parseMoney(m[1]); if (v === null) return null; return v * (m[2] ? (m[2] === "מיליון" ? 1_000_000 : 1000) : 1); }
  const w = WORDS.find(([re]) => re.test(q));
  return w ? w[1] * 100 : null;
}
const findPct = (q: string) => { const m = /(\d{1,3}(?:\.\d+)?)\s*(%|אחוז)/.exec(q); return m ? Math.min(100, Number(m[1])) : null; };

const CAT_WORDS: [RegExp, string][] = [
  [/דלק|תדלוק|בנזין/, "fuel"], [/סופר|מזון|אוכל לבית|מצרכים|קניות לבית/, "groceries"], [/מסעד|משלוח|וולט|אוכל בחוץ|בתי קפה|קפה/, "restaurants"],
  [/מנוי/, "subscriptions"], [/ביטוח/, "insurance"], [/בגד|ביגוד|נעל/, "clothing"], [/חשבונות|חשמל|ארנונה|מים|סלולר/, "bills"], [/שכירות|שכר דירה|דיור|משכנתא/, "housing"],
  [/תחבורה|חניה|חנייה|מונית|רכבת|אוטובוס/, "transport"], [/רכב|מוסך/, "car"], [/בילוי|קולנוע|הופע/, "fun"], [/בריאות|תרופ|רופא|פארם/, "health"], [/לימוד|קורס|ספרים/, "education"],
  [/חופשה|חופשות|טיסה|מלון/, "vacation"], [/חיות|כלב|חתול/, "pets"], [/הלוואה|הלוואות/, "loans"], [/קניות|שופינג/, "shopping"],
];

interface Period { from: Day; to: Day; label: string }
export function findPeriod(q: string, today: Day): Period {
  const cur = monthOf(today);
  const whole = (ym: string, label: string): Period => ({ from: `${ym}-01`, to: dayInMonth(ym, 31), label });
  if (/אתמול/.test(q)) { const y = addDays(today, -1); return { from: y, to: y, label: "אתמול" }; }
  if (/היום/.test(q)) return { from: today, to: today, label: "היום" };
  if (/שבוע שעבר|השבוע הקודם/.test(q)) { const w = addDays(weekStart(today), -7); return { from: w, to: addDays(w, 6), label: "בשבוע שעבר" }; }
  if (/השבוע/.test(q)) return { from: weekStart(today), to: today, label: "השבוע" };
  if (/חודש שעבר|חודש הקודם|החודש הקודם/.test(q)) { const p = addMonthsYm(cur, -1); return whole(p, `ב${monthName(p)}`); }
  const n = /(\d+)\s*(?:ה)?חודשים/.exec(q);
  if (n) return { from: `${addMonthsYm(cur, -Number(n[1]) + 1)}-01`, to: today, label: `ב-${n[1]} החודשים האחרונים` };
  if (/שנה שעברה/.test(q)) { const y = +today.slice(0, 4) - 1; return { from: `${y}-01-01`, to: `${y}-12-31`, label: `ב-${y}` }; }
  if (/השנה/.test(q)) return { from: `${today.slice(0, 4)}-01-01`, to: today, label: "השנה" };
  const mi = MONTHS_HE.findIndex((m) => new RegExp(`(^|\\s|ב)${m}(\\s|\\?|$)`).test(q));
  if (mi >= 0) { let ym = `${today.slice(0, 4)}-${String(mi + 1).padStart(2, "0")}`; if (ym > cur) ym = addMonthsYm(ym, -12); return whole(ym, `ב${monthName(ym, ym.slice(0, 4) !== today.slice(0, 4))}`); }
  return { from: monthStart(today), to: today, label: "החודש" };
}

export function ask(question: string, ctx: Ctx, o: Overview): Answer {
  const q = question.replace(/[\u200e\u200f]/g, "").trim();
  const M = (a: Agorot) => formatMoney(a);
  const cats = categoryMap(ctx.state.categories), nameOf = (id: string) => cats.get(id)?.name ?? "אחר";
  if (!ctx.state.transactions.length && !o.balance) return { title: "עוד אין לי על מה להסתמך", text: "ייבא דף חשבון או פירוט כרטיס, ואוכל לענות לפי הנתונים שלך.", followUps: [] };
  const pctv = findPct(q), amount = findAmount(q);
  const noBalance: Answer = { title: "חסרה יתרת בנק", text: "כדי לענות צריך יתרה. ייבא דף חשבון של מזרחי טפחות או הזן יתרה ידנית במסך חשבון ואשראי." };

  // ── מה אם אצמצם
  if (pctv !== null && /צמצ|אקצץ|קיצוץ|אוריד|להוריד|אפחית|פחות/.test(q)) {
    const { rows, months } = categoryAverages(ctx, o.rows);
    if (!months) return { title: "אין עדיין חודש מלא", text: "צריך לפחות חודש מלא אחד של נתונים כדי לחשב ממוצע." };
    const cat = CAT_WORDS.find(([re]) => re.test(q))?.[1];
    const pool = cat ? rows.filter((r) => r.categoryId === cat) : rows;
    const base = sum(pool.map((r) => r.monthly)), save = mulBps(base, Math.round(pctv * 100));
    const variable = sum(rows.filter((r) => !cats.get(r.categoryId)?.fixed).map((r) => r.monthly));
    return {
      title: `${M(save)} בחודש`, text: `צמצום של ${pctv}% ${cat ? `ב${nameOf(cat)}` : "בכלל ההוצאות"} חוסך ${M(save)} בחודש, שהם ${M(save * 12)} בשנה.`,
      lines: [{ label: `ממוצע חודשי (${months} חודשים מלאים)`, amount: base }, { label: `קיצוץ ${pctv}%`, amount: -save }, { label: "חיסכון בשנה", amount: save * 12 }, { label: "חיסכון ב-3 שנים", amount: save * 36 }],
      note: cat ? undefined : `חלק מההוצאות קבועות וקשה לקצץ בהן. אם הקיצוץ יבוא רק מההוצאות המשתנות (${M(variable)}), צריך להוריד אותן ב-${variable > 0 ? Math.min(100, Math.round((save * 100) / variable)) : 0}%.`,
      followUps: ["איפה אני יכול לחסוך בלי לפגוע באיכות החיים?"],
    };
  }
  // ── כמה זמן לחסוך
  if (/(כמה זמן|מתי|תוך כמה).*(לחסוך|אחסוך|אגיע|יעד|להגיע)/.test(q)) {
    const g = ctx.state.goals.find((g) => normMerchant(q).includes(normMerchant(g.name)));
    const target = amount ?? (g ? goalStatus(g, ctx.today).left : null);
    if (target === null) return { title: "איזה סכום?", text: "כתוב סכום, למשל: כמה זמן ייקח לי לחסוך 50,000 שקל?" };
    const saved = avg(o.history.slice(0, 3).map((h) => h.saved)), net = avg(o.history.slice(0, 3).map((h) => h.net));
    const rates: [string, number][] = [["לפי ההפקדות בפועל", saved], ["לפי יעד החיסכון שהגדרת", ctx.state.settings.savingsTarget], ["אם כל העודף החודשי ייחסך", net]];
    const usable = rates.filter(([, r]) => r > 0);
    if (!usable.length) return { title: "בקצב הנוכחי לא מגיעים ליעד", text: `בחודשים האחרונים לא היו הפקדות לחיסכון, והעודף החודשי הממוצע הוא ${M(net)}. הפקדה של ${M(Math.ceil(target / 24))} בחודש תביא אותך ל-${M(target)} תוך שנתיים.` };
    const [, r] = usable[0], n = monthsToSave(target, r)!;
    return {
      title: n < 24 ? `${n} חודשים` : `${Math.floor(n / 12)} שנים${n % 12 ? ` ו-${n % 12} חודשים` : ""}`, text: `${usable[0][0]} (${M(r)} בחודש), ל-${M(target)} מגיעים ב${monthName(addMonthsYm(o.ym, n), true)}.`,
      lines: usable.map(([label, rr]) => ({ label: `${label}: ${monthsToSave(target, rr)} חודשים`, amount: rr })), note: "הערכה לינארית, ללא ריבית או תשואה, ומאפס. אם כבר יש לך סכום בצד, הזמן מתקצר.",
      followUps: ["מה יקרה אם אצמצם את ההוצאות ב-15%?"],
    };
  }
  // ── האם אני יכול להרשות לעצמי
  if (/להרשות|לקנות|רכישה|אפשר לי לקנות|כדאי לי לקנות/.test(q) && amount !== null) {
    if (o.safe.cash === null) return noBalance;
    const s = o.safe, after = s.cash! - amount, bAfter = s.budgetLeft === null ? null : s.budgetLeft - amount;
    const ok = after >= 0, okB = bAfter === null || bAfter >= 0;
    const third = Math.ceil(amount / 3);
    return {
      title: ok && okB ? "כן, זה אפשרי" : ok ? "אפשרי מבחינת היתרה, אבל חורג מהתקציב" : "לא כדאי עכשיו",
      text: ok ? `אחרי רכישה של ${M(amount)} יישארו ${M(after)} פנויים מעל כל ההתחייבויות, החיסכון והרזרבה.${okB ? "" : ` התקציב החודשי ייחרג ב-${M(-bAfter!)}.`}` : `חסרים ${M(-after)} כדי לכסות גם את הרכישה וגם את ההתחייבויות, החיסכון והרזרבה עד ${longDay(s.horizon)}.`,
      lines: [...s.cashLines, { label: "הרכישה", amount: -amount }, { label: "נשאר פנוי", amount: after }],
      note: ok && okB ? "החישוב לא סופר הכנסות שלא אישרת." : `פריסה ל-3 תשלומים של כ-${M(third)} מקלה על החודש הזה, אבל תופסת ${M(amount - third)} מהחודשים הבאים.`,
    };
  }
  // ── אחרי חיובי האשראי
  if (/אחרי.*(אשראי|חיוב|כרטיס)/.test(q)) {
    if (!o.balance) return noBalance;
    const open = o.charges.filter((c) => !c.settled && c.date <= o.safe.horizon), t = sum(open.map((c) => c.amount));
    return {
      title: M(o.balance.amount + t), text: `זו היתרה אחרי כל חיובי האשראי הידועים עד ${longDay(o.safe.horizon)}, לפני הכנסות וחשבונות אחרים.`,
      lines: [{ label: "יתרה בבנק", amount: o.balance.amount }, ...open.map((c) => ({ label: `${ctx.accounts.get(c.accountId)?.name}, ${shortDay(c.date)}`, amount: c.amount }))],
      note: open.some((c) => c.estimated) ? "חלק מהחיובים מוערכים: תאריך החיוב חושב לפי יום החיוב של הכרטיס או שהעסקה עוד לא אומתה." : undefined,
    };
  }
  // ── מנויים
  if (/מנוי|מנויים|חיובים קבועים/.test(q) && !/כמה הוצאתי/.test(q)) {
    const subs = o.recurring.filter((r) => r.direction === "out" && r.active && r.categoryId === "subscriptions");
    if (!subs.length) return { title: "לא זוהו מנויים", text: "מנוי מזוהה אחרי שלושה חיובים במרווחים חודשיים מאותו בית עסק." };
    const t = sum(subs.map((r) => Math.round(r.amount / r.months)));
    const up = subs.filter((r) => r.amount > r.prevAmount);
    return {
      title: `${M(t)} בחודש על ${subs.length} מנויים`, text: `בשנה זה ${M(t * 12)}. ${up.length ? `התייקרו לאחרונה: ${up.map((r) => r.merchant).join(", ")}.` : "אף מנוי לא התייקר בחיוב האחרון."}`,
      lines: subs.map((r) => ({ label: r.merchant, amount: r.amount * (12 / r.months), hint: `${M(r.amount)} בחודש` })), note: "הסכומים ברשימה הם שנתיים. אין לי מידע על השימוש בפועל, לכן השאלה לכל שורה היא מתי השתמשת בה לאחרונה.",
    };
  }
  // ── איפה לחסוך
  if (/(איפה|איך).*(לחסוך|לקצץ|לצמצם)/.test(q)) return savingIdeas(ctx, o);
  // ── השוואה לחודש קודם
  if (/עלו|ירדו|ביחס|לעומת|השווא|יותר מהחודש/.test(q)) {
    const prev = addMonthsYm(o.ym, -1), d = dayOf(ctx.today);
    const cur = o.rows.filter((r) => monthOf(r.date) === o.ym && r.date <= ctx.today), pr = o.rows.filter((r) => monthOf(r.date) === prev && dayOf(r.date) <= d);
    if (!pr.length) return { title: "אין נתונים לחודש הקודם", text: `לא מצאתי הוצאות ב${monthName(prev)} עד ה-${d} בחודש.` };
    const a = totalSpend(cur), b = totalSpend(pr), diff = a - b;
    const pm = new Map(byCategory(pr).map((c) => [c.categoryId, c.amount])), cm = new Map(byCategory(cur).map((c) => [c.categoryId, c.amount]));
    const deltas = [...new Set([...pm.keys(), ...cm.keys()])].map((id) => ({ id, d: (cm.get(id) ?? 0) - (pm.get(id) ?? 0) })).sort((x, y) => (diff >= 0 ? y.d - x.d : x.d - y.d)).slice(0, 4).filter((x) => x.d !== 0);
    return {
      title: diff > 0 ? `כן, ב-${M(diff)}` : diff < 0 ? `לא, הן ירדו ב-${M(-diff)}` : "ללא שינוי", text: `עד ה-${d} בחודש הוצאת ${M(a)}, לעומת ${M(b)} באותם ימים ב${monthName(prev)}${b > 0 ? ` (${diff >= 0 ? "עלייה" : "ירידה"} של ${Math.abs(Math.round((diff * 100) / b))}%)` : ""}.`,
      lines: deltas.map((x) => ({ label: nameOf(x.id), amount: x.d })), note: "השוואה של אותו מספר ימים בכל חודש, לפי תאריך הקנייה.",
    };
  }
  // ── על מה הכי הרבה
  if (/הכי (הרבה|גדול)|מבזבז|לאן הולך|לאן נעלם/.test(q)) {
    const p = findPeriod(q, ctx.today), rows = o.rows.filter((r) => r.date >= p.from && r.date <= p.to), t = totalSpend(rows), top = byCategory(rows).slice(0, 5);
    if (!top.length) return { title: "אין הוצאות בתקופה", text: `לא נרשמו הוצאות ${p.label}.` };
    const m = byMerchant(rows)[0];
    return { title: nameOf(top[0].categoryId), text: `${p.label} יצאו ${M(top[0].amount)} על ${nameOf(top[0].categoryId)}, ${t > 0 ? Math.round((top[0].amount * 100) / t) : 0}% מתוך ${M(t)}. בית העסק הגדול ביותר: ${m.merchant}, ${M(m.amount)}.`, lines: top.map((c) => ({ label: nameOf(c.categoryId), amount: c.amount, hint: `${c.count} עסקאות` })), followUps: ["איפה אני יכול לחסוך בלי לפגוע באיכות החיים?"] };
  }
  // ── כמה הוצאתי על X
  if (/כמה.*(הוצאתי|שילמתי|עלה|עלו|יצא|בזבזתי)/.test(q)) {
    const p = findPeriod(q, ctx.today);
    const custom = ctx.state.categories.find((c) => q.includes(c.name));
    const mer = (/(?:על|ב-|אצל|ב)\s*"?([^"?]+?)"?\s*(?:החודש|השבוע|השנה|אתמול|היום|בחודש|ב-?\d|\?|$)/.exec(q)?.[1] ?? "").trim();
    const known = mer.length > 1 ? byMerchant(o.rows).find((x) => { const n = normMerchant(x.merchant), k = normMerchant(mer); return k.length > 1 && n.includes(k); }) : undefined;
    const cat = custom?.id ?? CAT_WORDS.find(([re]) => re.test(q))?.[1];
    const f = cat ? { categoryId: cat } : known ? { merchant: mer } : null;
    if (!f && mer.length > 1 && !/^(הכל|סך)/.test(mer) && !/החודש|השבוע|השנה/.test(mer)) return { title: "לא מצאתי", text: `אין קטגוריה או בית עסק בשם "${mer}" בתנועות שלך.` };
    const rows = o.rows.filter((r) => matchesFilter(ctx, { from: p.from, to: p.to, ...f }, r)), t = totalSpend(rows), what = cat ? `על ${nameOf(cat)}` : f ? `ב${known!.merchant}` : "בסך הכל";
    const avgM = cat ? categoryAverages(ctx, o.rows).rows.find((r) => r.categoryId === cat)?.monthly : undefined;
    return { title: M(t), text: `${p.label} הוצאת ${M(t)} ${what}, ב-${rows.length} עסקאות.${avgM ? ` הממוצע החודשי שלך: ${M(avgM)}.` : ""}`, lines: byMerchant(rows).slice(0, 5).map((m) => ({ label: m.merchant, amount: m.amount, hint: `${m.count} עסקאות` })), txIds: rows.map((r) => r.txId!).filter(Boolean) };
  }
  // ── יתרה / תחזית / הכנסות
  if (/יתרה|כמה יש לי בבנק|בחשבון/.test(q)) return o.balance ? { title: M(o.balance.amount), text: `יתרה נכון ל-${longDay(o.balance.asOf)}, כולל תנועות מאוחרות יותר שנרשמו.` } : noBalance;
  if (/סוף החודש|תחזית|צפוי/.test(q)) return o.balance ? { title: M(o.monthEndCertain!), text: `זו היתרה הצפויה בסוף החודש לפי התחייבויות ידועות והכנסות שאישרת בלבד. עם הכנסות משוערות וקצב ההוצאות הרגיל: ${M(o.monthEndExpected!)}.` } : noBalance;
  if (/הכנסה|הכנסות|הרווחתי|משכורת/.test(q)) return { title: M(o.month.income), text: `זה סך ההכנסות שהתקבלו החודש. ${o.history[0] ? `ב${monthName(o.history[0].ym)} התקבלו ${M(o.history[0].income)}.` : ""}` };
  if (/חסכתי|חיסכון/.test(q)) return { title: M(o.month.saved), text: `הופקדו החודש לחיסכון, ${o.month.savingsRate}% מההכנסה. ${ctx.state.settings.savingsTarget ? `היעד: ${M(ctx.state.settings.savingsTarget)}, נותרו ${M(o.savingsLeft)}.` : "עוד לא הגדרת יעד חודשי."}` };
  // ── כמה נשאר
  if (/נשאר|להוציא|פנוי|מותר|יומי/.test(q)) {
    if (o.safe.amount === null) return noBalance;
    const s = o.safe, byB = s.reason === "budget";
    return { title: M(s.amount!), text: s.reason === "short" ? `אין כרגע כסף פנוי. ${s.cash! < 0 ? `חסרים ${M(-s.cash!)} כדי לכסות את ההתחייבויות, החיסכון והרזרבה.` : "התקציב החודשי נוצל."}` : `עד סוף החודש, שהם ${M(s.daily)} ליום. ${byB ? "המגבלה היא התקציב החודשי, לא היתרה." : `המגבלה היא היתרה: היום הצר ביותר הוא ${longDay(s.tightDay!)}.`}`, lines: byB ? s.budgetLines : s.cashLines };
  }
  return { title: "לא הבנתי את השאלה", text: "אני מנוע כללים מקומי, לא מודל שפה, ולכן מבין שאלות על הוצאות, יתרה, תחזית, מנויים, יעדים ורכישות.", followUps: SUGGESTED.slice(0, 4) };
}

export interface Idea { id: string; title: string; text: string; monthly: Agorot }
/** רעיונות לחיסכון מנתונים בלבד. הסכומים הם אומדן שמרני ומוצגים ככאלה. */
export function ideas(ctx: Ctx, o: Overview): Idea[] {
  const out: Idea[] = [], M = (a: Agorot) => formatMoney(a), cats = categoryMap(ctx.state.categories);
  const { rows, months } = categoryAverages(ctx, o.rows);
  const variable = rows.filter((r) => !cats.get(r.categoryId)?.fixed && !["health", "education", "other", "unitemized"].includes(r.categoryId)).slice(0, 3);
  for (const r of variable) if (r.monthly >= 20_000) {
    const save = mulBps(r.monthly, 1000);
    out.push({ id: `cut:${r.categoryId}`, title: `10% פחות ב${cats.get(r.categoryId)?.name}`, text: `הממוצע שלך הוא ${M(r.monthly)} בחודש (${months} חודשים). ירידה ל-${M(r.monthly - save)} שווה ${M(save * 12)} בשנה.`, monthly: save });
  }
  for (const r of o.recurring.filter((x) => x.active && x.direction === "out" && x.categoryId === "subscriptions").slice(0, 4)) {
    const m = Math.round(r.amount / r.months);
    out.push({ id: `sub:${r.key}`, title: `לבדוק את ${r.merchant}`, text: `${M(m)} בחודש, ${M(m * 12)} בשנה. ביטול או הקפאה הם חיסכון מלא בלי לשנות הרגלים אחרים.`, monthly: m });
  }
  const since = addDays(ctx.today, -90);
  const fees = -sum(ctx.live.filter((t) => t.kind === "fee" && t.purchaseDate >= since).map((t) => t.amount));
  if (fees > 1500) out.push({ id: "fees", title: "עמלות בנק וכרטיסים", text: `שילמת ${M(fees)} ב-90 הימים האחרונים. כדאי לבקש הנחה או מסלול עמלות. חיסכון אפשרי: עד ${M(Math.round(fees / 3) * 12)} בשנה.`, monthly: Math.round(fees / 3) });
  const small = o.rows.filter((r) => r.categoryId === "restaurants" && r.amount > 0 && r.amount <= 6000 && r.date >= since);
  if (small.length >= 12) { const t = Math.round(totalSpend(small) / 3); out.push({ id: "small", title: "קניות קטנות של אוכל וקפה", text: `${small.length} עסקאות עד ${M(6000)} ב-90 יום, ${M(t)} בחודש. לוותר על אחת מכל ארבע שווה ${M(Math.round(t / 4) * 12)} בשנה.`, monthly: Math.round(t / 4) }); }
  return out.sort((a, b) => b.monthly - a.monthly);
}
function savingIdeas(ctx: Ctx, o: Overview): Answer {
  const xs = ideas(ctx, o).slice(0, 5);
  if (!xs.length) return { title: "אין עדיין מספיק נתונים", text: "אחרי חודש מלא אחד אוכל להצביע על קטגוריות ומנויים לפי הנתונים שלך." };
  return { title: `עד ${formatMoney(sum(xs.map((x) => x.monthly)))} בחודש`, text: xs[0].text, lines: xs.map((x) => ({ label: x.title, amount: x.monthly })), note: "אומדן. רעיונות שונים יכולים לחפוף, ולכן הסכום הכולל הוא תקרה ולא הבטחה.", followUps: ["אילו מנויים כדאי לבדוק מחדש?", "מה יקרה אם אצמצם את ההוצאות ב-15%?"] };
}
