import { detectColumns, normHeader, type Cell, type Sheet } from "./table";

export interface PdfItem { str: string; x: number; y: number; w: number; h: number }
const HEB = /[\u0590-\u05ff]/;
const reverse = (s: string) => [...s].reverse().join("").replace(/[()[\]]/g, (c) => ({ "(": ")", ")": "(", "[": "]", "]": "[" })[c]!);
/** בחלק מקובצי ה-PDF הטקסט העברי שמור בסדר חזותי הפוך. מזהים לפי מילות מפתח הפוכות. */
export function isVisualOrder(items: PdfItem[]): boolean {
  const all = items.map((i) => i.str).join(" ");
  const count = (ws: string[]) => ws.reduce((n, w) => n + (all.split(w).length - 1), 0);
  const words = ["תאריך", "סכום", "יתרה", "עסקה", "חיוב", "זכות", "חובה", "כרטיס", "בית"];
  return count(words.map(reverse)) > count(words);
}
/** הופך רק רצפים עבריים. מספרים ולטינית בתוך המחרוזת נשארים בכיוונם. */
export function fixVisual(s: string): string {
  if (!HEB.test(s)) return s;
  return reverse(s).replace(/[A-Za-z0-9][A-Za-z0-9.,/\-:%$]*/g, (m) => [...m].reverse().join(""));
}

/** בונה טבלה ממיקומי הטקסט: שורות לפי גובה, ועמודות לפי מיקום הכותרות. */
export function pdfToSheet(pages: PdfItem[][]): Sheet {
  const visual = isVisualOrder(pages.flat());
  const rows: Cell[][] = [];
  let cols: { x0: number; x1: number }[] | null = null;
  for (const page of pages) {
    const items = page.filter((i) => i.str.trim()).map((i) => ({ ...i, str: visual ? fixVisual(i.str.trim()) : i.str.trim() }));
    const lines: PdfItem[][] = [];
    for (const it of [...items].sort((a, b) => b.y - a.y)) {
      const l = lines.find((l) => Math.abs(l[0].y - it.y) <= Math.max(2.5, it.h * 0.4));
      if (l) l.push(it); else lines.push([it]);
    }
    for (const line of lines) {
      line.sort((a, b) => b.x - a.x); // מימין לשמאל
      // מאחדים מילים סמוכות לתא אחד
      const cells: { str: string; x0: number; x1: number }[] = [];
      for (const it of line) {
        const c = cells[cells.length - 1];
        if (c && c.x0 - (it.x + it.w) < Math.max(4, it.h * 0.55)) { c.str += ` ${it.str}`; c.x0 = Math.min(c.x0, it.x); }
        else cells.push({ str: it.str, x0: it.x, x1: it.x + it.w });
      }
      const hdr = detectColumns(cells.map((c) => c.str));
      if (Object.keys(hdr).length >= 3 && hdr.date !== undefined) { cols = cells.map((c) => ({ x0: c.x0, x1: c.x1 })); rows.push(cells.map((c) => normHeader(c.str))); continue; }
      const hasDate = cells.some((c) => /^\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}/.test(c.str));
      if (!cols || !hasDate) { rows.push([cells.map((c) => c.str).join(" ")]); continue; }
      const out: Cell[] = cols.map(() => null);
      for (const c of cells) {
        const mid = (c.x0 + c.x1) / 2;
        let best = 0, bd = Infinity;
        cols.forEach((k, i) => { const over = Math.min(c.x1, k.x1) - Math.max(c.x0, k.x0); const d = over > 0 ? -over : Math.min(Math.abs(mid - (k.x0 + k.x1) / 2), Math.abs(c.x1 - k.x1), Math.abs(c.x0 - k.x0)); if (d < bd) { bd = d; best = i; } });
        out[best] = out[best] ? `${out[best]} ${c.str}` : c.str;
      }
      rows.push(out);
    }
  }
  return { name: "PDF", rows };
}
