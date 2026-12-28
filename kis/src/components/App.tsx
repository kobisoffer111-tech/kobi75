"use client";
import { Bell, ChartNoAxesColumn, CreditCard, Eye, EyeOff, List, LockKeyhole, PiggyBank, Plus, Settings2, WalletMinimal, WifiOff } from "lucide-react";
import { NavProvider, SCREENS, useNav, type Screen } from "../client/nav";
import { StoreProvider, useStore } from "../client/store";
import { EMPTY_STATE } from "../lib/types";
import { Auth, Locked, OfflineEmpty } from "../screens/Auth";
import { AccountsScreen, AccountSheet, BalanceSheet } from "../screens/Accounts";
import { AlertsSheet, ExplainSheet, Onboarding, OverviewScreen } from "../screens/Overview";
import { BudgetScreen } from "../screens/Budget";
import { InsightsScreen } from "../screens/Insights";
import { SettingsScreen } from "../screens/Settings";
import { TransactionsScreen, TxListSheet, TxSheet } from "../screens/Transactions";
import { ApplePaySheet } from "../screens/ApplePay";
import { ImportSheet } from "../screens/Import";
import { Logo } from "./ui";

const ICON: Record<Screen, typeof List> = { overview: WalletMinimal, transactions: List, accounts: CreditCard, budget: PiggyBank, insights: ChartNoAxesColumn, settings: Settings2 };
const BODY: Record<Screen, () => React.ReactNode> = { overview: OverviewScreen, transactions: TransactionsScreen, accounts: AccountsScreen, budget: BudgetScreen, insights: InsightsScreen, settings: SettingsScreen };

export default function App() { return <StoreProvider empty={EMPTY_STATE}><NavProvider><Root /></NavProvider></StoreProvider>; }
function Root() {
  const { phase, toasts, state } = useStore();
  return <>{phase === "loading" ? <div className="min-h-dvh grid place-items-center"><div className="animate-pulse"><Logo size={56} /><span className="sr-only">טוען</span></div></div> : phase === "auth" ? <Auth /> : phase === "locked" ? <Locked /> : phase === "offline-empty" ? <OfflineEmpty /> : !state.settings.onboarded && !state.accounts.length ? <Onboarding /> : <Shell />}
    <div className="fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] md:bottom-6 z-[60] flex flex-col items-center gap-2 pointer-events-none px-4" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`sheet rounded-xl px-4 py-3 shadow-xl max-w-md ${t.tone === "bad" ? "bg-neg-soft text-neg" : "bg-ink text-bg"}`}>{t.m}</div>)}</div></>;
}
function Shell() {
  const { screen, go, open, modals, close } = useNav(), { alerts, hidden, toggleHidden, state, offline, savedAt, queued, lock, logout } = useStore();
  const Body = BODY[screen], unread = alerts.filter((a) => !a.read).length;
  return <div className="md:ps-60">
    <nav aria-label="ניווט ראשי" className="fixed z-40 bottom-0 inset-x-0 md:inset-x-auto md:start-0 md:top-0 md:w-60 bg-bg/95 md:bg-bg border-t md:border-t-0 md:border-e border-line backdrop-blur-md md:backdrop-blur-none pb-[env(safe-area-inset-bottom)] md:p-4 md:flex md:flex-col">
      <div className="hidden md:flex items-center gap-2.5 px-2 pt-2 pb-8 text-[22px] font-semibold"><Logo size={32} />כיס</div>
      <ul className="grid grid-cols-6 md:flex md:flex-col md:gap-1 px-1 md:px-0">{(Object.keys(SCREENS) as Screen[]).map((s) => { const I = ICON[s], on = s === screen; return <li key={s}><button type="button" aria-current={on ? "page" : undefined} onClick={() => go(s)} className={`w-full h-[58px] md:h-11 flex flex-col md:flex-row items-center justify-center md:justify-start gap-1 md:gap-3 md:px-3 md:rounded-xl text-[11.5px] md:text-base transition-colors ${on ? "text-ink font-semibold md:bg-raised" : "text-ink3 hover:text-ink"}`}><I className={`size-[22px] md:size-5 ${on ? "text-accent-ink" : ""}`} strokeWidth={on ? 2.2 : 1.8} aria-hidden /><span className="md:hidden">{SCREENS[s].short}</span><span className="hidden md:inline">{SCREENS[s].title}</span></button></li>; })}</ul>
      {!state.demo && <button type="button" onClick={() => void lock()} className="hidden md:flex mt-auto items-center gap-3 h-11 px-3 rounded-xl text-ink3 hover:text-ink"><LockKeyhole className="size-5" strokeWidth={1.8} />נעילה</button>}
    </nav>
    {state.demo && <div className="bg-accent-soft text-ink px-5 pt-[max(8px,env(safe-area-inset-top))] pb-2 text-[15px] flex items-center justify-between gap-3"><span>מצב דמו. כל הנתונים בדויים.</span><button type="button" className="font-semibold text-accent-ink h-9 shrink-0" onClick={() => void logout()}>יציאה</button></div>}
    {offline && <div className="bg-raised px-5 py-2 text-[15px] flex items-center gap-2" role="status"><WifiOff className="size-4 shrink-0 text-warn" aria-hidden /><span>לא מקוון. מוצג העותק מ-{savedAt ? new Date(savedAt).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "הסנכרון האחרון"}{queued ? queued === 1 ? ", רישום אחד ממתין" : `, ${queued} רישומים ממתינים` : ""}.</span></div>}
    <header className={`sticky top-0 z-30 bg-bg/90 backdrop-blur-md ${state.demo ? "" : "pt-[env(safe-area-inset-top)]"}`}><div className="mx-auto max-w-5xl px-5 md:px-8 h-14 flex items-center justify-between"><h1 className="text-[21px]">{SCREENS[screen].title}</h1><div className="flex -me-2.5">
      <button type="button" className="iconbtn" aria-pressed={hidden} aria-label={hidden ? "הצגת סכומים" : "הסתרת סכומים"} onClick={toggleHidden}>{hidden ? <EyeOff className="size-[21px]" strokeWidth={1.8} /> : <Eye className="size-[21px]" strokeWidth={1.8} />}</button>
      <button type="button" className="iconbtn relative" aria-label={unread ? `התראות, ${unread} חדשות` : "התראות"} onClick={() => open({ t: "alerts" })}><Bell className="size-[21px]" strokeWidth={1.8} />{unread > 0 && <span className="absolute top-0.5 end-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-btn text-white text-[11px] font-semibold grid place-items-center num">{unread}</span>}</button>
      <button type="button" className="iconbtn" aria-label="הוספת תנועה" onClick={() => open({ t: "tx" })}><Plus className="size-6" strokeWidth={1.8} /></button></div></div></header>
    <main className="mx-auto max-w-5xl px-5 md:px-8 pb-[calc(96px+env(safe-area-inset-bottom))] md:pb-16"><div key={screen} className="fade"><Body /></div></main>
    {modals.map((m, i) => m.t === "tx" ? <TxSheet key={i} tx={m.tx} onClose={close} /> : m.t === "txlist" ? <TxListSheet key={i} title={m.title} ids={m.ids} onClose={close} /> : m.t === "import" ? <ImportSheet key={i} onClose={close} /> : m.t === "alerts" ? <AlertsSheet key={i} onClose={close} /> : m.t === "explain" ? <ExplainSheet key={i} onClose={close} /> : m.t === "account" ? <AccountSheet key={i} account={m.account} onClose={close} /> : m.t === "balance" ? <BalanceSheet key={i} accountId={m.accountId} onClose={close} /> : <ApplePaySheet key={i} onClose={close} />)}
  </div>;
}
