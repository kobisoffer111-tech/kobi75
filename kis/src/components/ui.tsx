"use client";
import { AlertTriangle, Banknote, BookOpen, Car, ChartLine, CircleEllipsis, Coins, CreditCard, Fuel, HeartPulse, House, Landmark, PawPrint, PiggyBank, Plane, ReceiptText, Repeat, Shield, Shirt, ShoppingBag, ShoppingBasket, Tag, Ticket, TrainFront, Utensils, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useStore } from "../client/store";
import { formatMoney, parseMoney, type Agorot } from "../lib/money";

const ICONS: Record<string, LucideIcon> = { home: House, receipt: ReceiptText, basket: ShoppingBasket, utensils: Utensils, car: Car, fuel: Fuel, shield: Shield, train: TrainFront, ticket: Ticket, bag: ShoppingBag, shirt: Shirt, heart: HeartPulse, book: BookOpen, repeat: Repeat, paw: PawPrint, plane: Plane, landmark: Landmark, piggy: PiggyBank, chart: ChartLine, coins: Coins, alert: AlertTriangle, dots: CircleEllipsis, card: CreditCard, cash: Banknote, tag: Tag };
export const ICON_NAMES = Object.keys(ICONS);
export function CatIcon({ icon, className = "size-[18px]" }: { icon: string; className?: string }) { const I = ICONS[icon] ?? Tag; return <I className={className} strokeWidth={1.8} aria-hidden />; }

/** מסתיר סכומים גם בתוך משפטים */
export const maskText = (s: string) => s.replace(/\u200e?[-+]?₪[\d,.]+\u200e?/g, "₪•••");
export function Money({ v, sign, round, className = "" }: { v: Agorot | null; sign?: boolean; round?: boolean; className?: string }) {
  const { hidden } = useStore();
  if (v === null) return <span className={className}>אין נתון</span>;
  return <span className={className} dir="ltr">{hidden ? <span aria-label="סכום מוסתר">₪•••</span> : formatMoney(v, { sign, round })}</span>;
}
export function Txt({ children }: { children: string }) { const { hidden } = useStore(); return <>{hidden ? maskText(children) : children}</>; }

export function Section({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`py-6 ${className}`}>{(title || action) && <div className="flex items-center justify-between gap-3 mb-3 min-h-9"><h2 className="text-[19px]">{title}</h2>{action}</div>}{children}</section>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="py-8 text-ink2"><p className="font-semibold text-ink">{title}</p>{children && <p className="mt-1 max-w-[46ch]">{children}</p>}{action && <div className="mt-4">{action}</div>}</div>;
}
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange(v: NoInfer<T>): void; options: readonly (readonly [NoInfer<T>, string])[]; label: string }) {
  return <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-raised p-1 overflow-x-auto no-bar">{options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={`flex-1 min-w-fit h-9 px-3 rounded-[9px] text-[15px] whitespace-nowrap transition-colors ${v === value ? "bg-bg text-ink font-semibold" : "text-ink2"}`}>{l}</button>)}</div>;
}
export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange(v: boolean): void; label: string; hint?: string }) {
  return <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="w-full flex items-center justify-between gap-4 py-3 text-start"><span><span className="block">{label}</span>{hint && <span className="block text-sm text-ink3">{hint}</span>}</span><span className={`shrink-0 w-[50px] h-[30px] rounded-full p-[3px] transition-colors ${on ? "bg-btn" : "bg-raised"}`}><span className={`block size-6 rounded-full bg-white transition-transform ${on ? "-translate-x-5" : ""}`} /></span></button>;
}
export function Field({ label, hint, children, error }: { label: string; hint?: ReactNode; error?: string | null; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="mb-4"><label htmlFor={id} className="block text-[15px] text-ink2 mb-1.5">{label}</label>{children(id)}{error ? <p className="mt-1.5 text-sm text-neg" role="alert">{error}</p> : hint && <p className="mt-1.5 text-sm text-ink3">{hint}</p>}</div>;
}
/** שדה סכום: מפענח מחרוזת לאגורות, בלי נקודה צפה */
export function MoneyField({ label, value, onChange, hint, allowEmpty, autoFocus }: { label: string; value: Agorot | null; onChange(v: Agorot | null): void; hint?: ReactNode; allowEmpty?: boolean; autoFocus?: boolean }) {
  const [t, setT] = useState(value === null ? "" : formatMoney(value, { symbol: false }).replace(/\u200e/g, "")), bad = t.trim() !== "" && parseMoney(t) === null;
  return <Field label={label} hint={hint} error={bad ? "כתוב מספר, למשל 1,250.50" : !allowEmpty && t === "" ? null : null}>{(id) => <div className="relative"><input id={id} autoFocus={autoFocus} className="field num ps-9" dir="ltr" style={{ textAlign: "right" }} inputMode="decimal" autoComplete="off" value={t} aria-invalid={bad} onChange={(e) => { setT(e.target.value); onChange(parseMoney(e.target.value)); }} placeholder="0" /><span className="absolute start-3.5 top-1/2 -translate-y-1/2 text-ink3 hidden" aria-hidden>₪</span></div>}</Field>;
}
export function Select({ label, value, onChange, children, hint }: { label: string; value: string; onChange(v: string): void; children: ReactNode; hint?: string }) {
  return <Field label={label} hint={hint}>{(id) => <select id={id} className="field appearance-none" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>}</Field>;
}
export function CategoryOptions({ exclude = [] }: { exclude?: string[] }) {
  const { cats } = useStore(); const all = [...cats.values()].filter((c) => c.id !== "unitemized" && !exclude.includes(c.id)), top = all.filter((c) => !c.parentId);
  return <>{top.map((c) => [<option key={c.id} value={c.id}>{c.name}</option>, ...all.filter((x) => x.parentId === c.id).map((x) => <option key={x.id} value={x.id}>{`${c.name} / ${x.name}`}</option>)])}</>;
}

let depth = 0;
export function Sheet({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null, my = ++depth; document.body.style.overflow = "hidden"; ref.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (my !== depth) return; if (e.key === "Escape") close.current();
      if (e.key === "Tab" && ref.current) { const f = [...ref.current.querySelectorAll<HTMLElement>("button,input,select,textarea,a[href],[tabindex='0']")].filter((x) => !x.hasAttribute("disabled") && x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && (document.activeElement === a || document.activeElement === ref.current)) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
    };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); depth--; if (!depth) document.body.style.overflow = ""; prev?.focus?.(); };
  }, []);
  return <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center"><div className="absolute inset-0 bg-black/60 fade" onClick={onClose} aria-hidden /><div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`sheet relative bg-surface w-full ${wide ? "md:max-w-4xl" : "md:max-w-lg"} max-h-[92dvh] rounded-t-[26px] md:rounded-[26px] flex flex-col outline-none`}><header className="flex items-center justify-between ps-5 pe-2 pt-3 pb-1"><h2 className="text-[19px]">{title}</h2><button type="button" className="iconbtn" onClick={onClose} aria-label="סגירה"><X className="size-5" /></button></header><div className="overflow-y-auto overscroll-contain px-5 pt-2 pb-[max(24px,env(safe-area-inset-bottom))]">{children}</div></div></div>;
}
export function Meter({ pct, tone = "accent", label }: { pct: number; tone?: "accent" | "warn" | "bad" | "pos"; label: string }) {
  const c = { accent: "var(--accent)", warn: "var(--warn)", bad: "var(--neg)", pos: "var(--pos-mark)" }[tone];
  return <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, pct))} className="h-2 rounded-full overflow-hidden" style={{ background: `color-mix(in oklab, ${c} 20%, transparent)` }}><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: c }} /></div>;
}
export function Lines({ lines }: { lines: { label: string; amount: Agorot; hint?: string }[] }) {
  return <dl className="divide-y divide-line">{lines.map((l, i) => <div key={i} className="flex items-baseline justify-between gap-4 py-2.5"><dt>{l.label}{l.hint && <span className="block text-sm text-ink3"><Txt>{l.hint}</Txt></span>}</dt><dd className="num shrink-0"><Money v={l.amount} /></dd></div>)}</dl>;
}
export function Confirm({ title, text, action, onClose, onYes, bad }: { title: string; text: string; action: string; bad?: boolean; onClose(): void; onYes(): Promise<unknown> | void }) {
  const [busy, setBusy] = useState(false);
  return <Sheet title={title} onClose={onClose}><p className="text-ink2 mb-6">{text}</p><div className="flex gap-3"><button type="button" className={`btn ${bad ? "btn-bad" : "btn-main"} flex-1`} disabled={busy} onClick={async () => { setBusy(true); await onYes(); setBusy(false); onClose(); }}>{action}</button><button type="button" className="btn btn-soft" onClick={onClose}>ביטול</button></div></Sheet>;
}
export function Logo({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden><path d="M9 4.5h14a3 3 0 0 1 3 3V14H6V7.5a3 3 0 0 1 3-3Z" fill="var(--accent-ink)" /><path d="M3.5 10.5c4 3.6 8 5 12.500 5s8.500-1.400 12.500-5V20A8.500 8.500 0 0 1 20 28.500h-8A8.500 8.500 0 0 1 3.500 20v-9.500Z" fill="var(--btn)" /><path d="M6.500 16.200c3 1.900 6 2.700 9.500 2.700s6.500-.8 9.500-2.700" stroke="#fff" strokeWidth="1.500" strokeDasharray="2.200 2" strokeLinecap="round" /></svg>;
}
