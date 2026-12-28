/** שכבת הרשת היחידה של הלקוח. גרסת התצוגה המקדימה מחליפה את הקובץ הזה במימוש בזיכרון. */
export class ApiError extends Error { constructor(readonly status: number, message: string, readonly code?: string) { super(message); } }
export const PREVIEW = false;
export async function request<T = unknown>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T; etag: string | null }> {
  let r: Response;
  try { r = await fetch(`/api/${path.split("/").map(encodeURIComponent).join("/")}`, { method, credentials: "same-origin", cache: "no-store", headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new ApiError(0, "אין חיבור לרשת"); }
  if (r.status === 304) return { status: 304, data: null as T, etag: null };
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, (data as { error?: string })?.error ?? "הפעולה נכשלה", (data as { code?: string })?.code);
  return { status: r.status, data: data as T, etag: r.headers.get("etag") };
}
