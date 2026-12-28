"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Account, Tx } from "../lib/types";
export type Screen = "overview" | "transactions" | "accounts" | "budget" | "insights" | "settings";
export const SCREENS: Record<Screen, { title: string; short: string }> = {
  overview: { title: "סקירה כללית", short: "סקירה" }, transactions: { title: "תנועות", short: "תנועות" }, accounts: { title: "חשבון ואשראי", short: "אשראי" },
  budget: { title: "תקציב וחיסכון", short: "תקציב" }, insights: { title: "תובנות", short: "תובנות" }, settings: { title: "הגדרות וחיבורים", short: "הגדרות" },
};
export type Modal = { t: "tx"; tx?: Tx; ids?: undefined } | { t: "txlist"; title: string; ids: string[] } | { t: "import" } | { t: "alerts" } | { t: "explain" } | { t: "account"; account?: Account } | { t: "balance"; accountId?: string } | { t: "applepay" };
interface Nav { screen: Screen; go(s: Screen): void; modals: Modal[]; open(m: Modal): void; close(): void; question: string | null; askAtlas(q: string | null): void }
const C = createContext<Nav | null>(null);
export const useNav = () => { const n = useContext(C); if (!n) throw new Error("no nav"); return n; };
/** בתצוגה המקדימה הכתובת settings שמורה למארח, ולכן יש לה שם חלופי */
const ALIAS = "connections", hashOf = (s: Screen) => (s === "settings" ? ALIAS : s);
const read = (): Screen => { const h = typeof location === "undefined" ? "" : location.hash.replace(/^#\/?/, ""); if (h === ALIAS) return "settings"; return h in SCREENS ? (h as Screen) : "overview"; };
export function NavProvider({ children }: { children: ReactNode }) {
  const [screen, setScreen] = useState<Screen>("overview"), [modals, setModals] = useState<Modal[]>([]), [question, setQ] = useState<string | null>(null);
  useEffect(() => { const f = () => { setScreen(read()); setModals([]); window.scrollTo(0, 0); }; setScreen(read()); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  const go = useCallback((s: Screen) => { setModals([]); if (read() === s) { setScreen(s); window.scrollTo({ top: 0, behavior: "smooth" }); } else location.hash = hashOf(s); }, []);
  const v = useMemo<Nav>(() => ({ screen, go, modals, open: (m) => setModals((x) => [...x, m]), close: () => setModals((x) => x.slice(0, -1)), question, askAtlas: (q) => { setQ(q); if (q) go("insights"); } }), [screen, go, modals, question]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
