"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { computeAlerts, visibleAlerts, type Alert } from "../lib/engine/alerts";
import { makeCtx, overview, type Ctx, type Filter, type Overview } from "../lib/engine/core";
import { addDays, addMonthsYm, dayInMonth, monthEnd, monthOf, monthStart, todayIL, weekStart, type Day, monthName, longDay } from "../lib/dates";
import { categoryMap } from "../lib/categories";
import type { AppState, Category, Settings, Tx } from "../lib/types";
import { ApiError, PREVIEW, request } from "./backend";
import { clearOffline, lastActive, loadQueue, loadSnapshot, saveQueue, saveSnapshot, touch } from "./offline";

export interface AuthStatus { setup: boolean; needsCode: boolean; passkey: boolean; signedIn: boolean; locked: boolean; demo: boolean; name: string | null; push: string | null }
export type PeriodKind = "day" | "week" | "month" | "quarter" | "year" | "custom";
export interface Period { kind: PeriodKind; from: Day; to: Day; offset: number }
export function makePeriod(kind: PeriodKind, offset: number, today: Day): Period {
  if (kind === "day") { const d = addDays(today, offset); return { kind, offset, from: d, to: d }; }
  if (kind === "week") { const w = addDays(weekStart(today), offset * 7); return { kind, offset, from: w, to: addDays(w, 6) }; }
  if (kind === "quarter") { const m = +today.slice(5, 7) - 1, ym = addMonthsYm(`${today.slice(0, 4)}-01`, Math.floor(m / 3) * 3 + offset * 3); return { kind, offset, from: `${ym}-01`, to: dayInMonth(addMonthsYm(ym, 2), 31) }; }
  if (kind === "year") { const y = +today.slice(0, 4) + offset; return { kind, offset, from: `${y}-01-01`, to: `${y}-12-31` }; }
  if (kind === "custom") return { kind, offset: 0, from: monthStart(today), to: today };
  const ym = addMonthsYm(monthOf(today), offset); return { kind: "month", offset, from: `${ym}-01`, to: monthEnd(`${ym}-01`) };
}
export function periodLabel(p: Period): string {
  if (p.kind === "day") return longDay(p.from);
  if (p.kind === "month") return monthName(p.from.slice(0, 7), true);
  if (p.kind === "quarter") return `רבעון ${Math.floor((+p.from.slice(5, 7) - 1) / 3) + 1}, ${p.from.slice(0, 4)}`;
  if (p.kind === "year") return p.from.slice(0, 4);
  return `${longDay(p.from)} עד ${longDay(p.to)}`;
}
type Phase = "loading" | "auth" | "locked" | "ready" | "offline-empty";
interface Store {
  phase: Phase; auth: AuthStatus | null; state: AppState; ctx: Ctx; o: Overview; alerts: (Alert & { read: boolean })[]; cats: Map<string, Category>; today: Day;
  offline: boolean; savedAt: string | null; queued: number; hidden: boolean; toggleHidden(): void;
  period: Period; setPeriod(p: Period): void; filter: Filter; setFilter(f: Filter): void; fullFilter: Filter;
  refresh(force?: boolean): Promise<void>; api<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
  /** פעולה + רענון + הודעה. מחזיר false אם נכשלה */
  act(fn: () => Promise<unknown>, ok?: string): Promise<boolean>; addTx(t: Tx): Promise<boolean>; settings(p: Partial<Settings>): Promise<boolean>;
  toast(m: string, tone?: "ok" | "bad"): void; toasts: { id: number; m: string; tone: "ok" | "bad" }[]; lock(): Promise<void>; logout(): Promise<void>; enter(): Promise<void>;
}
const C = createContext<Store | null>(null);
export const useStore = () => { const s = useContext(C); if (!s) throw new Error("no store"); return s; };

function applyTheme(t: Settings["theme"]) {
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#080b1a" : "#f4f5fb");
  // העדפת תצוגה בלבד, כדי שהטעינה הבאה לא תהבהב בצבע הלא נכון
  if (!PREVIEW) document.cookie = `kis_theme=${dark ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax`;
}

export function StoreProvider({ children, empty }: { children: ReactNode; empty: AppState }) {
  const [phase, setPhase] = useState<Phase>("loading"), [auth, setAuth] = useState<AuthStatus | null>(null), [state, setState] = useState<AppState>(empty), [today, setToday] = useState<Day>(() => todayIL());
  const [offline, setOffline] = useState(false), [savedAt, setSavedAt] = useState<string | null>(null), [queue, setQueue] = useState<Tx[]>([]), [hiddenNow, setHiddenNow] = useState<boolean | null>(null);
  const [period, setPeriod] = useState<Period>(() => makePeriod("month", 0, todayIL())), [filter, setFilter] = useState<Filter>({}), [toasts, setToasts] = useState<Store["toasts"]>([]);
  const etag = useRef<string | null>(null), phaseRef = useRef(phase); phaseRef.current = phase;
  const toast = useCallback((m: string, tone: "ok" | "bad" = "ok") => { const id = Date.now() + Math.random(); setToasts((x) => [...x.slice(-2), { id, m, tone }]); setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), tone === "bad" ? 6000 : 3200); }, []);

  const onLocked = useCallback(() => { etag.current = null; setState(empty); setPhase("locked"); }, [empty]);
  const flush = useCallback(async () => {
    const q = await loadQueue(); if (!q.length) return;
    const left: Tx[] = [];
    for (const t of q) try { const { createdAt, ...rest } = t; void createdAt; await request("POST", "c/transactions", rest); } catch (e) { if (e instanceof ApiError && e.status === 400) toast(`רישום "${t.merchant}" נדחה: ${e.message}`, "bad"); else left.push(t); }
    await saveQueue(left); setQueue(left); if (left.length < q.length) { etag.current = null; toast(q.length - left.length === 1 ? "הרישום שנשמר במכשיר סונכרן" : `${q.length - left.length} רישומים סונכרנו`); }
  }, [toast]);
  const loadOffline = useCallback(async () => {
    setOffline(true); const c = await loadSnapshot();
    if (!c) { if (phaseRef.current !== "ready") setPhase("offline-empty"); return; }
    const idle = Date.now() - (await lastActive());
    if (phaseRef.current !== "ready" && !c.state.demo && idle > c.state.settings.lockMinutes * 60_000) { setPhase("offline-empty"); return; }
    const q = await loadQueue(); setQueue(q); setSavedAt(c.savedAt); setState({ ...c.state, transactions: [...c.state.transactions, ...q] }); applyTheme(c.state.settings.theme); setPhase("ready");
  }, []);
  const refresh = useCallback(async (force = false) => {
    try {
      if (!PREVIEW) await flush();
      const r = await request<AppState>("GET", "state", undefined, !force && etag.current ? { "if-none-match": etag.current } : {});
      setOffline(false); setToday(todayIL());
      if (r.status === 304) return;
      etag.current = r.etag; setState(r.data); setSavedAt(new Date().toISOString()); applyTheme(r.data.settings.theme); setPhase("ready"); if (!PREVIEW) void saveSnapshot(r.data);
    } catch (e) {
      const st = e instanceof ApiError ? e.status : -1;
      if (st === 0) await loadOffline(); else if (st === 423) onLocked(); else if (st === 401) { setState(empty); await clearOffline(); setPhase("auth"); } else toast(e instanceof Error ? e.message : "שגיאה", "bad");
    }
  }, [empty, flush, loadOffline, onLocked, toast]);
  const enter = useCallback(async () => {
    try { const a = (await request<AuthStatus>("GET", "auth/status")).data; setAuth(a); if (!a.signedIn) setPhase("auth"); else if (a.locked) onLocked(); else { etag.current = null; await touch(); await refresh(true); } }
    catch { await loadOffline(); }
  }, [loadOffline, onLocked, refresh]);
  useEffect(() => { void enter(); if ("serviceWorker" in navigator && !PREVIEW && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {}); }, [enter]);

  useEffect(() => { window.scrollTo(0, 0); }, [phase]);

  const lock = useCallback(async () => { if (state.demo) { toast("אין נעילה במצב דמו"); return; } try { await request("POST", "auth/lock"); } catch { /* הנעילה בשרת תקרה לבד לפי זמן */ } onLocked(); }, [onLocked, state.demo, toast]);
  // נעילה אחרי חוסר פעילות, וגם כשחוזרים לאפליקציה אחרי זמן ברקע
  useEffect(() => {
    if (phase !== "ready") return;
    let last = Date.now(); const ms = state.settings.lockMinutes * 60_000;
    const bump = () => { if (Date.now() - last > 10_000) void touch(); last = Date.now(); };
    const check = () => { if (!state.demo && Date.now() - last > ms) void lock(); };
    const vis = () => { if (document.visibilityState === "visible") { check(); if (Date.now() - last <= ms) void refresh(); } };
    const evs = ["pointerdown", "keydown", "scroll"] as const; evs.forEach((e) => window.addEventListener(e, bump, { passive: true })); document.addEventListener("visibilitychange", vis); window.addEventListener("online", vis); const t = setInterval(check, 10_000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); document.removeEventListener("visibilitychange", vis); window.removeEventListener("online", vis); clearInterval(t); };
  }, [phase, state.settings.lockMinutes, state.demo, lock, refresh]);

  const api = useCallback(async <T,>(m: string, p: string, b?: unknown) => { try { return (await request<T>(m, p, b)).data; } catch (e) { if (e instanceof ApiError && e.status === 423) onLocked(); if (e instanceof ApiError && e.status === 401) setPhase("auth"); throw e; } }, [onLocked]);
  const act = useCallback(async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); await refresh(); if (ok) toast(ok); return true; } catch (e) { toast(e instanceof ApiError && e.status === 0 ? "הפעולה הזו דורשת חיבור לרשת" : e instanceof Error ? e.message : "הפעולה נכשלה", "bad"); return false; } }, [refresh, toast]);
  const addTx = useCallback(async (t: Tx) => {
    const { createdAt, ...rest } = t; void createdAt;
    try { await request("POST", "c/transactions", rest); await refresh(); toast("התנועה נשמרה"); return true; }
    catch (e) { if (e instanceof ApiError && e.status === 0) { const q = [...(await loadQueue()), t]; await saveQueue(q); setQueue(q); setOffline(true); setState((s) => ({ ...s, transactions: [...s.transactions, t] })); toast("נשמר במכשיר. יסונכרן כשיחזור החיבור"); return true; } if (e instanceof ApiError && e.status === 423) onLocked(); toast(e instanceof Error ? e.message : "השמירה נכשלה", "bad"); return false; }
  }, [onLocked, refresh, toast]);
  const settings = useCallback((p: Partial<Settings>) => { if (p.theme) applyTheme(p.theme); return act(() => request("PATCH", "settings", p)); }, [act]);
  const logout = useCallback(async () => { try { await request("POST", "auth/logout"); } finally { await clearOffline(); etag.current = null; setState(empty); setHiddenNow(null); setFilter({}); setPeriod(makePeriod("month", 0, todayIL())); if (location.hash) location.hash = "overview"; await enter(); } }, [empty, enter]);

  const calc = useMemo(() => { const ctx = makeCtx(state, today), o = overview(ctx); return { ctx, o, cats: categoryMap(state.categories), alerts: visibleAlerts(ctx, computeAlerts(ctx, o)) }; }, [state, today]);
  const value: Store = { phase, auth, state, today, ...calc, offline, savedAt, queued: queue.length, hidden: hiddenNow ?? state.settings.hideAmounts, toggleHidden: () => setHiddenNow(!(hiddenNow ?? state.settings.hideAmounts)), period, setPeriod, filter, setFilter, fullFilter: { ...filter, from: period.from, to: period.to }, refresh, api, act, addTx, settings, toast, toasts, lock, logout, enter };
  return <C.Provider value={value}>{children}</C.Provider>;
}
export const clientId = () => { const b = crypto.getRandomValues(new Uint8Array(12)); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_"); };
