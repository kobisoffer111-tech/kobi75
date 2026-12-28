import type { Category, Rule, TxKind } from "./types";

const c = (id: string, name: string, icon: string, fixed = false): Category => ({ id, name, icon, fixed, parentId: null, createdAt: "" });
export const BUILTIN: Category[] = [
  c("housing", "דיור", "home", true), c("bills", "חשבונות", "receipt", true), c("groceries", "מזון וסופרמרקט", "basket"),
  c("restaurants", "מסעדות ומשלוחים", "utensils"), c("car", "רכב", "car"), c("fuel", "דלק", "fuel"), c("insurance", "ביטוחים", "shield", true),
  c("transport", "תחבורה", "train"), c("fun", "בילויים", "ticket"), c("shopping", "קניות", "bag"), c("clothing", "ביגוד", "shirt"),
  c("health", "בריאות", "heart"), c("education", "לימודים", "book"), c("subscriptions", "מנויים", "repeat", true), c("pets", "חיות מחמד", "paw"),
  c("vacation", "חופשות", "plane"), c("loans", "הלוואות", "landmark", true), c("savings", "חיסכון", "piggy"), c("investments", "השקעות", "chart"),
  c("income", "הכנסות", "coins"), c("unexpected", "הוצאות בלתי צפויות", "alert"), c("other", "אחר", "dots"),
];
/** קטגוריה מחושבת: חלק מחיוב אשראי בבנק שאין לו עדיין פירוט עסקאות */
export const UNITEMIZED: Category = c("unitemized", "אשראי ללא פירוט", "card");

export function normMerchant(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u200e\u200f\u202a-\u202e"'`׳״.,*\-_/\\|()[\]:;#]+/g, " ")
    .replace(/\b(ltd|inc|com|il|www)\b/g, " ")
    .replace(/(^|\s)(בע\s?מ|בעמ|סניף|חנות)(?=\s|$)/g, " ")
    .replace(/(^|\s)\d{2,}(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Pat = [RegExp, string, TxKind?];
/** ל-JS אין גבולות מילה בעברית, לכן "<" ו-">" בתבנית מתורגמים לתחילת ולסוף מילה. */
const re = (src: string) => new RegExp(src.replace(/<\(/g, "(?:^|\\s)(?:").replace(/</g, "(?:^|\\s)").replace(/>/g, "(?=\\s|$)"));

const DICT: Pat[] = ([
  ["סופר ?פארם|super ?pharm|<be>|פארם>|pharm|<מכבי>|<כללית>|<מאוחדת>|<לאומית>|מרפאה|<רופא|<שיניים|אופטיק|בית מרקחת|פיזיו", "health"],
  ["מקס סטוק|max stock|amazon|אמזון|aliexpress|עליאקספרס|ebay|<ksp>|<באג>|מחסני חשמל|איקאה|ikea|הום סנטר|home center|<ace>|<אייס>|דיינמיקה|idigital|איידיגיטל|לאסט פרייס|<temu>|<זאפ>", "shopping"],
  ["רמי לוי תקשורת|<019>", "bills"],
  ["שופרסל|רמי לוי|יוחננוף|<ויקטורי>|טיב טעם|יינות ביתן|קרפור|carrefour|אושר עד|חצי חינם|מגה בעיר|מחסני השוק|<am ?pm>|<סופר|מכולת|פרש מרקט|שוק העיר|<ירקות|<קצבי|<מאפי", "groceries"],
  ["וולט|<wolt|תן ביס|10bis|סיבוס|cibus|מקדונלד|mcdonald|בורגר|burger|פיצה|pizza|ארומה|aroma|<קפה>|<cafe>|coffee|<גרג>|<מסעד|<סושי>|שווארמה|פלאפל|לנדוור|japanika|גפניקה|ג פניקה|<גלידה|<גלידת|קונדיטור", "restaurants"],
  ["<פז>|yellow|<דלק>|<סונול>|sonol|דור אלון|אלונית|תחנת תדלוק|<delek>|<ten>", "fuel"],
  ["ביטוח לאומי", "bills"],
  ["<ביטוח|<הראל>|<מגדל>|<הפניקס>|<כלל>|מנורה מבטחים|<איילון>|<ליברה>|<libra>|<aig>|<וישור>|wesure", "insurance"],
  ["חברת החשמל|<חשמל>|<מקורות>|תאגיד המים|מי אביבים|<מיתב>|<הגיחון>|פלגי שרון|<גז>|סופרגז|אמישראגז|פזגז|ארנונה|עיריי?ת|<בזק>|<הוט>|hot mobile|<פרטנר>|<partner>|<סלקום>|cellcom|<פלאפון>|pelephone|גולן טלקום|<yes>", "bills"],
  ["netflix|נטפליקס|spotify|ספוטיפיי|apple bill|itunes|google one|google storage|youtube|disney|openai|chatgpt|<claude|anthropic|<adobe|<figma|midjourney|<canva|icloud|microsoft|dropbox|<הולמס|holmes place|גו אקטיב|חדר כושר", "subscriptions"],
  ["<רב ?קו>|רכבת ישראל|<אגד>|<דן>|מטרופולין|<קווים>|moovit|<gett>|<גט>|<yango|<uber>|<מונית|<bird>|<pango>|<פנגו>|סלופארק|cellopark|<חניון|<חני?יה>|<חניה>|כביש 6|נתיבי|דרך ארץ|אוטותל", "transport"],
  ["<מוסך|צמיג|<טסט>|משרד הרישוי|טיפול רכב|שטיפת|אביזרי רכב|<חלפים", "car"],
  ["<zara>|<זארה>|<h ?& ?m>|קסטרו|castro|<פוקס>|<fox>|רנואר|renuar|<גולף>|<נייקי>|<nike>|adidas|אדידס|terminal x|טרמינל איקס|<shein>|<asos>|<מנגו>|<mango>|bershka|אמריקן איגל|<דלתא>|<נעלי", "clothing"],
  ["סינמה|cinema|יס פלאנט|planet|רב חן|תיאטרון|<היכל|הופעה|eventim|<leaan>|<לאן>|<בר>|<פאב>|באולינג|מוזיאון|<steam|playstation|xbox", "fun"],
  ["<קורס|<מכללה>|<מכללת|אוניברסיט|udemy|coursera|רשם המתווכים|<מתווכים>|סטימצקי|צומת ספרים|שכר לימוד", "education"],
  ["booking|airbnb|<אל על>|<el al>|ישראייר|<ארקיע>|<wizz|ryanair|<מלון|<hotel|אגודה|<agoda|expedia|דיוטי|duty free|james richardson", "vacation"],
  ["<פט>|<pet|וטרינר|אניפט|all4pet|<חיות", "pets"],
  ["שכר דירה|<שכד>|<שכ ד>|ועד בית|משכנתא", "housing"], ["<הלוו?אה|<הלוו?אות", "loans"],
] as [string, string][]).map(([p, c]) => [re(p), c]);

const BANK: Pat[] = ([
  ["<כאל>|<כ א ל>|<ויזה|כרטיסי אשראי לישראל|<מקס>(?! סטוק)|<max it|לאומי ?קארד|ישראכרט|אמריקן אקספרס|<דיינרס|חיוב כרטיס", "other", "card_debit"],
  ["כספומט|משיכת מזומן|<בנקט>|<atm>", "other", "cash"],
  ["פי?קדון|חי?סכון|<פק מ>", "savings", "savings"],
  ["<ני ע>|ניירות ערך|קרן נאמנות|גמל להשקעה|קופת גמל|השתלמות|interactive brokers|<מיטב>|אקסלנס|אלטשולר", "investments", "savings"],
  ["<עמלה|<עמלת|<עמלות|דמי ניהול|<ריבית|דמי כרטיס", "bills", "fee"],
] as [string, string, TxKind][]).map(([p, c, k]) => [re(p), c, k]);

const MAX_RE = re("<מקס>(?! סטוק)|<max it|לאומי ?קארד");
const CAL_RE = re("<כאל>|<כ א ל>|ויזה כ|כרטיסי אשראי לישראל|<דיינרס");
const OTHER_RE = re("ישראכרט|אמריקן אקספרס|<ויזה|חיוב כרטיס");
export function cardIssuer(text: string): "cal" | "max" | "other" | null {
  const s = normMerchant(text);
  return MAX_RE.test(s) ? "max" : CAL_RE.test(s) ? "cal" : OTHER_RE.test(s) ? "other" : null;
}

export interface Classified { kind: TxKind; categoryId: string; source: "auto" | "rule" }

/** כללים של המשתמש קודמים תמיד למילון המובנה. כלל מדויק קודם לכלל "מכיל", וארוך קודם לקצר. */
export function classify(merchant: string, amount: number, accountType: string, rules: Rule[]): Classified {
  const n = normMerchant(merchant);
  const isBank = accountType === "bank";
  let kind: TxKind = amount >= 0 ? (isBank ? "income" : "refund") : "expense";
  let categoryId = kind === "income" ? "income" : "other";
  let source: "auto" | "rule" = "auto";

  if (isBank) {
    const b = BANK.find(([r]) => r.test(n));
    if (b?.[2] && !(b[2] === "cash" && amount > 0)) {
      kind = b[2] === "fee" && amount > 0 ? "income" : b[2];
      categoryId = kind === "income" ? "income" : b[1];
    } else if (kind === "expense") {
      const hit = DICT.find(([r]) => r.test(n));
      if (hit) categoryId = hit[1];
    }
  } else {
    const hit = DICT.find(([r]) => r.test(n));
    if (hit) categoryId = hit[1];
    if (/עמלת המרה|עמלת מט|דמי כרטיס|עמלה/.test(n) && amount < 0) { kind = "fee"; categoryId = "bills"; }
  }
  const user = rules
    .filter((r) => { const p = normMerchant(r.pattern); return p && (r.matchType === "exact" ? n === p : n.includes(p)); })
    .sort((a, b) => (a.matchType === b.matchType ? b.pattern.length - a.pattern.length : a.matchType === "exact" ? -1 : 1))[0];
  if (user) { categoryId = user.categoryId; source = "rule"; if (user.kind) kind = user.kind; }
  return { kind, categoryId, source };
}

export const allCategories = (custom: Category[]): Category[] => [...BUILTIN, ...custom];
export function categoryMap(custom: Category[]): Map<string, Category> {
  return new Map([...BUILTIN, UNITEMIZED, ...custom].map((x) => [x.id, x]));
}
