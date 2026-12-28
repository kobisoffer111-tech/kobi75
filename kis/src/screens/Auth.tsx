"use client";
import { ScanFace, WifiOff } from "lucide-react";
import { startAuthentication } from "@simplewebauthn/browser";
import { useState, type FormEvent, type ReactNode } from "react";
import { useStore } from "../client/store";
import { ApiError, request } from "../client/backend";
import { Field, Logo } from "../components/ui";

const Frame = ({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) => <main className="min-h-dvh flex flex-col justify-center mx-auto w-full max-w-sm px-6 py-12"><Logo size={52} /><h1 className="text-[28px] mt-6 leading-tight">{title}</h1>{sub && <p className="text-ink2 mt-2">{sub}</p>}<div className="mt-7">{children}</div></main>;
const Err = ({ e }: { e: string | null }) => (e ? <p role="alert" className="text-neg mb-4">{e}</p> : null);
function useSubmit() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e instanceof ApiError ? e.message : (e as Error).name === "NotAllowedError" ? "האימות בוטל" : "הפעולה נכשלה. נסה שוב"); } finally { setBusy(false); } };
  return { busy, err, run };
}
export function Codes({ codes, onDone }: { codes: string[]; onDone(): void }) {
  const [ok, setOk] = useState(false);
  return <><p className="text-ink2 mb-4">8 קודים לשחזור הכניסה אם תשכח את הסיסמה. כל קוד עובד פעם אחת. הם לא יוצגו שוב.</p><ul dir="ltr" className="grid grid-cols-1 gap-1.5 bg-raised rounded-xl p-4 num text-center font-mono text-[15px]">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
    <button type="button" className="btn btn-soft w-full mt-4" onClick={() => void navigator.clipboard.writeText(codes.join("\n"))}>העתקה</button><label className="flex items-center gap-3 my-5"><input type="checkbox" className="size-5 accent-[var(--btn)]" checked={ok} onChange={(e) => setOk(e.target.checked)} />שמרתי אותם במקום בטוח</label><button type="button" className="btn btn-main w-full" disabled={!ok} onClick={onDone}>המשך</button></>;
}
async function passkey() { const o = (await request<{ id: string; options: Parameters<typeof startAuthentication>[0]["optionsJSON"] }>("POST", "auth/passkey/options", {})).data; const response = await startAuthentication({ optionsJSON: o.options }); await request("POST", "auth/passkey/verify", { id: o.id, response }); }

export function Auth() {
  const { auth, enter } = useStore(), { busy, err, run } = useSubmit(), [mode, setMode] = useState<"login" | "recover">("login"), [codes, setCodes] = useState<string[] | null>(null);
  const [name, setName] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [code, setCode] = useState("");
  const demo = <button type="button" className="btn w-full mt-3 text-accent-ink" disabled={busy} onClick={() => void run(async () => { await request("POST", "demo", {}); await enter(); })}>להתרשם עם נתוני דמו</button>;
  if (codes) return <Frame title="קודי שחזור"><Codes codes={codes} onDone={() => void enter()} /></Frame>;
  if (auth?.setup) return <Frame title="ברוך הבא לכיס" sub="יוצרים את החשבון היחיד בשרת הזה. הסיסמה נשמרת רק כטביעה מוצפנת.">
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void run(async () => { if (pw !== pw2) throw new ApiError(400, "הסיסמאות לא זהות"); setCodes((await request<{ codes: string[] }>("POST", "auth/setup", { name, password: pw, ...(code ? { code } : {}) })).data.codes); }); }}><Err e={err} />
      <Field label="איך לקרוא לך">{(id) => <input id={id} className="field" value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoComplete="name" />}</Field>
      <Field label="סיסמה לכיס" hint="לפחות 10 תווים. לא סיסמת הבנק שלך.">{(id) => <input id={id} className="field" type="password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={10} autoComplete="new-password" />}</Field>
      <Field label="הסיסמה שוב">{(id) => <input id={id} className="field" type="password" dir="ltr" value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" />}</Field>
      {auth.needsCode && <Field label="קוד התקנה" hint="הערך של KIS_SETUP_CODE מהגדרות השרת">{(id) => <input id={id} className="field" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" />}</Field>}
      <button className="btn btn-main w-full mt-2" disabled={busy}>יצירת חשבון</button></form>{demo}</Frame>;
  if (mode === "recover") return <Frame title="שחזור כניסה" sub="קוד שחזור אחד וסיסמה חדשה. כל המכשירים האחרים ינותקו."><form onSubmit={(e) => { e.preventDefault(); void run(async () => { await request("POST", "auth/recover", { code, password: pw }); await enter(); }); }}><Err e={err} />
    <Field label="קוד שחזור">{(id) => <input id={id} className="field" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" />}</Field><Field label="סיסמה חדשה" hint="לפחות 10 תווים">{(id) => <input id={id} className="field" type="password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={10} autoComplete="new-password" />}</Field>
    <button className="btn btn-main w-full" disabled={busy}>שחזור</button><button type="button" className="btn w-full mt-2 text-ink2" onClick={() => setMode("login")}>חזרה</button></form></Frame>;
  return <Frame title="כניסה לכיס"><PasswordForm path="auth/login" button="כניסה" /><button type="button" className="btn w-full mt-3 text-ink2" onClick={() => setMode("recover")}>שכחתי את הסיסמה</button>{demo}<Err e={err} /></Frame>;
}
function PasswordForm({ path, button }: { path: string; button: string }) {
  const { auth, enter } = useStore(), { busy, err, run } = useSubmit(), [pw, setPw] = useState("");
  return <>{auth?.passkey && <><button type="button" className="btn btn-main w-full" disabled={busy} onClick={() => void run(async () => { await passkey(); await enter(); })}><ScanFace className="size-5" aria-hidden />כניסה עם Face ID או מפתח גישה</button><p className="text-center text-ink3 my-4">או עם סיסמה</p></>}
    <form onSubmit={(e) => { e.preventDefault(); void run(async () => { await request("POST", path, { password: pw }); await enter(); }); }}><Err e={err} /><input type="text" autoComplete="username" value="kis" readOnly hidden /><Field label="סיסמה">{(id) => <input id={id} className="field" type="password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="current-password" />}</Field><button className={`btn w-full ${auth?.passkey ? "btn-soft" : "btn-main"}`} disabled={busy}>{button}</button></form></>;
}
export function Locked() { const { logout } = useStore(); return <Frame title="כיס נעול" sub="ננעל אחרי חוסר פעילות. הנתונים לא מוצגים עד לאימות."><PasswordForm path="auth/unlock" button="פתיחה" /><button type="button" className="btn w-full mt-3 text-ink2" onClick={() => void logout()}>התנתקות מהמכשיר</button></Frame>; }
export function OfflineEmpty() { const { enter } = useStore(); return <Frame title="אין חיבור לרשת" sub="כדי לפתוח את כיס אחרי נעילה צריך לאמת אותך מול השרת. אין גישה לעותק המקומי בלי אימות."><WifiOff className="size-8 text-ink3 mb-6" aria-hidden /><button type="button" className="btn btn-main w-full" onClick={() => void enter()}>ניסיון נוסף</button></Frame>; }
