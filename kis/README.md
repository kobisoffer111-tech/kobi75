<div dir="rtl">

# כיס

אפליקציית כספים אישית בעברית: כמה בטוח להוציא היום, מה עוד ירד באשראי, ואיפה אפשר לחסוך. מותקנת על האייפון כאפליקציה (PWA) ועובדת גם ב-Windows.

המאגר הזה ציבורי. יש בו קוד בלבד. לעולם אל תוסיף אליו דפי חשבון, גיבויים או קובץ `.env`.

## מדריכים

| מסמך | מה יש בו |
|---|---|
| [docs/deploy.md](docs/deploy.md) | התקנה מקומית ב-Windows, העלאה לכתובת פרטית, התקנה באייפון, עלויות |
| [docs/apple-pay.md](docs/apple-pay.md) | קליטה אוטומטית של תשלומי Apple Pay, לכאל ול-MAX בנפרד |
| [docs/integrations.md](docs/integrations.md) | מה אפשר לחבר בישראל, מה לא, כמה זה עולה, קישורים רשמיים |
| [docs/calculations.md](docs/calculations.md) | איך מחושב כל מספר |
| [docs/security.md](docs/security.md) | אבטחה, פרטיות, גיבוי ומחיקה |
| [docs/schema.sql](docs/schema.sql) | סכמת המסד |

## התחלה מהירה במחשב

דרוש Node.js 22 ומעלה.

</div>

```bash
cd kis
npm install
npm run dev
```

<div dir="rtl">

פותחים `http://localhost:3000`. בלי `DATABASE_URL` נוצר מסד מקומי בתיקיית `.data` ומפתח הצפנה מקומי. אפשר להיכנס למצב דמו, שמנותק לגמרי מהחשבון האמיתי.

## מבנה

| נתיב | תפקיד |
|---|---|
| `src/lib/engine` | מנוע החישוב, ללא תלות בשרת או בדפדפן |
| `src/lib/import` | קריאת Excel, CSV ו-PDF, זיהוי עמודות, התאמה וכפילויות |
| `src/server` | API, כניסה, הצפנה, מסד, סנכרון Financy, התראות |
| `src/screens`, `src/components` | הממשק |
| `src/preview` | תצוגת דמו בקובץ אחד, ללא שרת |

## בדיקות

</div>

```bash
npm test            # מנוע, ייבוא ו-API
npm run typecheck
npm run build && npm run test:e2e   # דפדפן אמיתי מול שרת אמיתי
```

<div dir="rtl">

בדיקות הדפדפן דורשות Playwright מותקן (`npm i -D playwright && npx playwright install chromium`). כדי להריץ את בדיקות ה-API מול PostgreSQL אמיתי מגדירים `TEST_DATABASE_URL` למסד ריק וזמני.

</div>
