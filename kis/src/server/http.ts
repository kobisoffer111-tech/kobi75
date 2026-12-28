export class HttpError extends Error { constructor(readonly status: number, message: string, readonly code?: string) { super(message); } }
export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });
export async function readJson(req: Request, limit = 1_000_000): Promise<Record<string, unknown>> {
  if (Number(req.headers.get("content-length") ?? 0) > limit) throw new HttpError(413, "הבקשה גדולה מדי");
  const t = await req.text();
  if (t.length > limit) throw new HttpError(413, "הבקשה גדולה מדי");
  if (!t) return {};
  try { const v = JSON.parse(t); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch { /* נופל לשגיאה */ }
  throw new HttpError(400, "גוף הבקשה לא תקין");
}
export const origin = (req: Request) => {
  if (process.env.KIS_ORIGIN) return new URL(process.env.KIS_ORIGIN).origin;
  const h = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  const p = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? new URL(req.url).protocol.replace(":", "");
  return `${p}://${h}`;
};
export const clientIp = (req: Request) => (req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local").trim();
