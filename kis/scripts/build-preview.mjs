// תצוגה מקדימה בקובץ HTML אחד, עם נתוני דמו בלבד וללא שרת. פלט: preview-dist/index.html
import { build } from "esbuild";
import postcss from "postcss";
import tw from "@tailwindcss/postcss";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const swap = { name: "swap", setup(b) { b.onResolve({ filter: /\/backend$/ }, (a) => (a.importer.includes("/preview/") ? undefined : { path: resolve("src/preview/backend.ts") })); } };
const r = await build({ entryPoints: ["src/preview/main.tsx"], bundle: true, minify: true, format: "esm", target: "es2022", jsx: "automatic", write: false, define: { "process.env.NODE_ENV": '"production"' }, plugins: [swap], external: ["fs", "crypto", "stream"], logLevel: "error" });
let css = (await postcss([tw({ optimize: true })]).process(readFileSync("src/app/globals.css", "utf8"), { from: "src/app/globals.css" })).css;
css = css.replace(/url\(["']?([^"')]+\.(woff2|woff))["']?\)( format\(["']?\w+["']?\))?,?/g, (m, f, ext, fmt) => { if (ext === "woff") return ""; const base = "node_modules/@fontsource/ibm-plex-sans-hebrew"; return `url(data:font/woff2;base64,${readFileSync(resolve(base, "files", f.split("/").pop())).toString("base64")})${fmt ?? ""}`; }).replace(/,(\s*[;}])/g, "$1");
mkdirSync("preview-dist", { recursive: true });
copyFileSync("node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs", "preview-dist/pdf.worker.min.mjs");
const raw = r.outputFiles[0].text;
if (!raw.includes('"/pdf.worker.min.mjs"')) throw new Error("pdf worker path not found");
const js = raw.replace('"/pdf.worker.min.mjs"', 'new URL("pdf.worker.min.mjs",document.baseURI).href').replace(/<\/script/gi, "<\\/script");
writeFileSync("preview-dist/index.html", `<!DOCTYPE html><html lang="he" dir="rtl" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#080b1a"><title>כיס, תצוגה מקדימה</title><meta name="claude:search" content="Demo preview of KIS (כיס), a Hebrew personal finance app: safe-to-spend, card charges, budgets, savings goals, statement import and a rule based assistant. All data is fictional and nothing is saved or connected. Dark navy and indigo, mobile first, right to left. Also known as budget tracker, expense manager, money dashboard."><style>${css}</style></head><body><div id="kis"></div><script type="module">${js}</script></body></html>`);
console.log(`preview-dist/index.html ${(readFileSync("preview-dist/index.html").length / 1e6).toFixed(1)}MB`);
