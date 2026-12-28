import type { Cell, Sheet } from "./table";

/** קריאת קובץ בדפדפן בלבד. הקובץ עצמו לא נשלח לשרת, רק השורות שאושרו. */
export async function readFile(file: File, password?: string): Promise<Sheet[]> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 5));
  if (String.fromCharCode(...head).startsWith("%PDF")) return [await readPdf(buf, password)];
  return readWorkbook(buf);
}

export async function readWorkbook(buf: ArrayBuffer): Promise<Sheet[]> {
  const XLSX = await import("@e965/xlsx");
  const bytes = new Uint8Array(buf);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b, isOle = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  let wb;
  if (isZip || isOle) wb = XLSX.read(bytes, { type: "array", cellDates: true });
  else {
    // CSV, או HTML עם סיומת xls. בודקים UTF-8 ואם הוא שבור עוברים לקידוד עברי ישן
    let text: string;
    if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes);
    else try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1255").decode(bytes); }
    if (!/<table|<html/i.test(text)) return [{ name: "CSV", rows: parseCsv(text.replace(/^\ufeff/, "")) }];
    wb = XLSX.read(text, { type: "string", raw: true });
  }
  return wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true, UTC: true }) }));
}

export function parseCsv(text: string): Cell[][] {
  const first = text.split(/\r?\n/).slice(0, 10).join("\n");
  const sep = ["\t", ";", ","].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = []; let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"' && cur === "") q = true; // גרשיים באמצע מילה, כמו בע"מ, הם תו רגיל
    else if (c === sep) { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim() || null));
}

export class PdfPasswordError extends Error {}
export async function readPdf(buf: ArrayBuffer, password?: string): Promise<Sheet> {
  // הגרסה התואמת לאחור תומכת גם ב-iOS ישן יותר
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined") pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const { pdfToSheet } = await import("./pdf");
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), password, isEvalSupported: false } as Parameters<typeof pdfjs.getDocument>[0]).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      pages.push(c.items.flatMap((it) => ("str" in it && it.str ? [{ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || 10 }] : [])));
    }
    if (!pages.flat().length) throw new Error("ב-PDF אין שכבת טקסט (כנראה סריקה). אפשר להוריד מהאתר קובץ Excel במקום.");
    return pdfToSheet(pages);
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException") throw new PdfPasswordError(password ? "סיסמת הקובץ שגויה" : "הקובץ מוגן בסיסמה");
    throw e;
  }
}
