"use client";
import { AlertTriangle, CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useState } from "react";
import { useNav, type Screen } from "../client/nav";
import { dataStatus } from "../client/status";
import { clientId, useStore } from "../client/store";
import { FlowChart, CategoryBars, IncomeChart, SavingsChart } from "../components/charts";
import { FilterBar } from "../components/filters";
import { Empty, Field, Lines, Logo, Meter, Money, MoneyField, Section, Sheet, Txt } from "../components/ui";
import type { Alert } from "../lib/engine/alerts";
import { cardUse, matchesFilter } from "../lib/engine/core";
import { health } from "../lib/engine/health";
import { longDay, shortDay } from "../lib/dates";
import type { Agorot } from "../lib/money";
import type { Institution } from "../lib/types";

const TONE = { bad: { I: AlertTriangle, c: "text-neg", l: "דחוף" }, warn: { I: CircleAlert, c: "text-warn", l: "שים לב" }, info: { I: Info, c: "text-accent-ink", l: "מידע" }, good: { I: CircleCheck, c: "text-pos", l: "טוב" } };
const CARD_BG = [["var(--card1)", "#10153c"], ["var(--card2)", "#fff"], ["var(--card3)", "#fff"]];

/** האלמנט המזהה של המוצר: כרטיסים שמציצים מתוך כיס, והסכום הפנוי עליו */
function Pocket() {
  const { o, ctx } = useStore(), { open, go } = useNav(), s = o.safe, cards = cardUse(ctx, o.charges).slice(0, 3), n = cards.length;
  const why = s.reason === "short" ? "אין כרגע סכום פנוי אחרי ההתחייבויות" : s.reason === "budget" ? "המגבלה היא התקציב, לא היתרה" : s.tightDay && s.tightDay !== o.today ? `אחרי כל מה שיורד עד ${longDay(s.tightDay)}` : "אחרי כל ההתחייבויות הידועות";
  return <div className="relative pt-3 max-w-[560px] mx-auto lg:mx-0" style={{ color: "var(--pocket-ink)" }}>
    <div className="px-5">{cards.map((c, i) => <button type="button" key={c.account.id} onClick={() => go("accounts")} className="card-peek relative w-full h-[74px] rounded-t-[18px] px-4 pt-3 flex items-start justify-between text-start" style={{ background: CARD_BG[i][0], marginTop: i ? -26 : 0, animationDelay: `${(n - i) * 60}ms`, zIndex: i, color: CARD_BG[i][1], marginInline: (n - 1 - i) * 5 }}>
      <span className="font-semibold">{c.account.name}{c.account.last4 && <span className="opacity-75 font-normal text-sm num mr-2" dir="ltr">··{c.account.last4}</span>}</span><span className="text-[15px]"><Money v={c.next ? -c.next.amount : 0} round className="font-semibold" />{c.next && <span className="opacity-80"> ב-{shortDay(c.next.date)}</span>}</span></button>)}</div>
    <div className="relative z-10" style={{ marginTop: n ? -46 : 0 }}>
      <svg viewBox="0 0 400 44" preserveAspectRatio="none" className="block w-full h-11" aria-hidden><path d="M0 18C0 6 8 0 18 3 66 20 128 27 200 27S334 20 382 3c10-3 18 3 18 15v26H0Z" fill="var(--pocket)" /></svg>
      <svg viewBox="0 0 400 44" preserveAspectRatio="none" className="absolute top-0 inset-x-0 w-full h-11" aria-hidden><path d="M10 16C64 33 128 38 200 38s136-5 190-22" fill="none" stroke="var(--stitch)" strokeWidth="1.5" strokeDasharray="7 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
      <div className="px-6 pt-3 pb-6 rounded-b-[36px]" style={{ background: "var(--pocket)" }}>
        <p className="text-[17px]" style={{ color: "var(--pocket-ink2)" }}>בטוח להוציא</p>
        {s.amount === null ? <><p className="text-[28px] font-semibold leading-tight mt-1">חסרה יתרת בנק</p><p className="mt-1.5" style={{ color: "var(--pocket-ink2)" }}>בלי יתרה אמיתית לא יוצג מספר.</p><button type="button" className="btn btn-sm mt-4 bg-white text-[#171d50]" onClick={() => open({ t: "balance" })}>הזנת יתרה</button></>
          : <><p className="text-[clamp(48px,15vw,68px)] font-semibold leading-[1.05] tracking-tight" data-testid="safe"><Money v={s.amount} round /></p>
            <p className="mt-2 text-[17px]"><Money v={s.daily} round className="font-semibold" /> ליום, {s.daysLeft === 1 ? "היום האחרון בחודש" : `עוד ${s.daysLeft} ימים בחודש`}</p><p className="text-[15px] mt-0.5" style={{ color: "var(--pocket-ink2)" }}>{why}</p>
            <button type="button" className="mt-3 h-11 -mb-2 font-semibold inline-flex items-center gap-1 underline underline-offset-4 decoration-[var(--stitch)]" onClick={() => open({ t: "explain" })}>איך זה חושב</button></>}
      </div></div></div>;
}
function Fact({ label, v, sub, tone, onClick }: { label: string; v: Agorot | null; sub?: React.ReactNode; tone?: string; onClick?(): void }) {
  const body = <><span className="block text-[15px] text-ink2">{label}</span><span className={`block text-[23px] font-semibold leading-snug ${tone ?? ""}`}><Money v={v} round /></span>{sub && <span className="block text-sm text-ink3">{sub}</span>}</>;
  return onClick ? <button type="button" onClick={onClick} className="flex flex-col items-start text-start py-3.5 w-full">{body}</button> : <div className="py-3.5">{body}</div>;
}
export function AlertRow({ a, onGo, onDismiss }: { a: Alert & { read?: boolean }; onGo(): void; onDismiss?(): void }) {
  const t = TONE[a.tone];
  return <li className="flex items-start gap-1 border-t border-line first:border-t-0"><button type="button" onClick={onGo} className="flex-1 flex gap-3 text-start py-3.5"><t.I className={`size-5 mt-0.5 shrink-0 ${t.c}`} aria-label={t.l} /><span><span className={`block ${a.read ? "" : "font-semibold"}`}><Txt>{a.title}</Txt></span><span className="block text-[15px] text-ink2"><Txt>{a.body}</Txt></span></span></button>{onDismiss && <button type="button" className="iconbtn mt-1" aria-label={`הסתרת ההתראה: ${a.title}`} onClick={onDismiss}><X className="size-[18px]" /></button>}</li>;
}
const LEVEL = { good: { I: CircleCheck, c: "text-pos", l: "טוב" }, ok: { I: CircleAlert, c: "text-warn", l: "סביר" }, bad: { I: AlertTriangle, c: "text-neg", l: "דורש שיפור" } };
function HealthList() {
  const { ctx, o } = useStore(), xs = health(ctx, o); if (!xs.length) return null;
  return <Section title="המצב הכללי"><ul className="divide-y divide-line">{xs.map((x) => { const L = LEVEL[x.level]; return <li key={x.id} className="py-3 flex items-start justify-between gap-4"><span><span className="block">{x.label}</span><span className="block text-sm text-ink3">{x.why}</span></span><span className="text-end shrink-0"><span className="block font-semibold">{x.value}</span><span className={`flex items-center justify-end gap-1 text-sm ${L.c}`}><L.I className="size-4" aria-hidden />{L.l}</span></span></li>; })}</ul></Section>;
}
export function OverviewScreen() {
  const { o, ctx, alerts, state, fullFilter } = useStore(), { go, open } = useNav(), st = dataStatus(ctx, o);
  const rows = o.rows.filter((r) => matchesFilter(ctx, fullFilter, r)), m = o.month, uses = cardUse(ctx, o.charges), limits = uses.filter((u) => u.limit !== null), avail = limits.reduce((s, u) => s + (u.available ?? 0), 0);
  const nextCharges = o.charges.filter((c) => !c.settled && c.amount < 0).slice(0, 4), bills = o.events.filter((e) => e.type !== "card" && e.amount < 0 && e.date <= o.safe.horizon), t = state.settings.savingsTarget, tone = { good: "text-pos", partial: "text-warn", stale: "text-neg", none: "text-neg" }[st.level], SI = st.level === "good" ? CircleCheck : CircleAlert;
  return <div className="lg:grid lg:grid-cols-[1.1fr_1fr] lg:gap-x-14"><div>
    <Pocket />
    <button type="button" onClick={() => go("settings")} className="flex items-start gap-2.5 text-start mt-5 text-[15px]"><SI className={`size-[18px] mt-0.5 shrink-0 ${tone}`} aria-hidden /><span><strong className="font-semibold">{st.label}.</strong> <span className="text-ink2">{st.detail} מקור: {st.source}.</span></span></button>
    <div className="grid grid-cols-2 gap-x-6 mt-4 border-t border-line [&>*:nth-child(n+3)]:border-t [&>*]:border-line">
      <Fact label="יתרה בבנק" v={o.balance?.amount ?? null} tone={o.balance && o.balance.amount < 0 ? "text-neg" : ""} sub={o.balance && `ידועה מ-${longDay(o.balance.asOf)}`} onClick={() => go("accounts")} />
      <Fact label="צפי לסוף החודש" v={o.monthEndCertain} tone={o.monthEndCertain !== null && o.monthEndCertain < 0 ? "text-neg" : ""} sub={o.monthEndExpected !== null && o.monthEndExpected !== o.monthEndCertain ? <>אומדן מלא: <Money v={o.monthEndExpected} round /></> : "לפי מה שידוע"} onClick={() => open({ t: "explain" })} />
      <Fact label="הכנסות החודש" v={m.income} tone="text-pos" onClick={() => go("transactions")} /><Fact label="הוצאות החודש" v={m.spend} sub={<>מהן קבועות: <Money v={m.fixed} round /></>} onClick={() => go("transactions")} />
      <Fact label="עוד ירד באשראי" v={o.outstanding} sub={o.futureInst ? <>מזה תשלומים: <Money v={o.futureInst} round /></> : undefined} onClick={() => go("accounts")} />
      <Fact label="מסגרת אשראי פנויה" v={limits.length ? avail : null} sub={limits.length < uses.length ? "חלק מהכרטיסים בלי מסגרת מוגדרת" : undefined} onClick={() => go("accounts")} />
      <Fact label="התחייבויות מהחשבון" v={-bills.reduce((s, e) => s + e.amount, 0)} sub={`עד ${longDay(o.safe.horizon)}`} onClick={() => go("accounts")} />
      <Fact label="נחסך החודש" v={m.saved} sub={<>{m.savingsRate}% מההכנסה{t ? <>, יעד <Money v={t} round /></> : ""}</>} onClick={() => go("budget")} />
    </div>
    {t > 0 && <Meter pct={(m.saved * 100) / t} tone="pos" label="חיסכון מול היעד החודשי" />}
    <HealthList />
  </div><div className="lg:pt-0">
    {alerts.length > 0 && <Section title="דורש תשומת לב" className="lg:!pt-3" action={alerts.length > 3 && <button type="button" className="text-accent-ink font-semibold h-9" onClick={() => open({ t: "alerts" })}>כל ההתראות ({alerts.length})</button>}><ul>{alerts.slice(0, 3).map((a) => <AlertRow key={a.id} a={a} onGo={() => a.txIds?.length ? open({ t: "txlist", title: a.title, ids: a.txIds }) : go(a.section as Screen)} />)}</ul></Section>}
    {nextCharges.length > 0 && <Section title="חיובי אשראי קרובים"><ul className="divide-y divide-line">{nextCharges.map((c) => <li key={c.accountId + c.date}><button type="button" className="w-full flex items-center justify-between py-3 text-start" onClick={() => open({ t: "txlist", title: `${ctx.accounts.get(c.accountId)?.name}, ${longDay(c.date)}`, ids: c.txIds })}><span>{ctx.accounts.get(c.accountId)?.name}<span className="block text-sm text-ink3">{longDay(c.date)}{c.estimated ? ", לפי מה שידוע" : ""}</span></span><Money v={-c.amount} className="num font-semibold" /></button></li>)}</ul></Section>}
    </div>
    <div className="lg:col-span-2 lg:grid lg:grid-cols-2 lg:gap-x-14 lg:border-t lg:border-line lg:mt-6"><div><FlowChart /><IncomeChart /></div><div className="border-t border-line lg:border-t-0 pt-3"><FilterBar /><CategoryBars rows={rows} /><SavingsChart /></div></div>
  </div>;
}

export function AlertsSheet({ onClose }: { onClose(): void }) {
  const { alerts, act, api, state } = useStore(), { go, open } = useNav(), now = () => new Date().toISOString(), ex = new Map(state.alertStates.map((a) => [a.id, a]));
  const mark = async (a: Alert, dismiss: boolean) => { const e = ex.get(a.id); await api("POST", "c/alertStates", { id: a.id, readAt: e?.readAt ?? now(), dismissedAt: dismiss ? now() : e?.dismissedAt ?? null, pushedAt: e?.pushedAt ?? null }); };
  return <Sheet title="התראות" onClose={onClose}>{!alerts.length ? <Empty title="הכול שקט">אין כרגע שום דבר שדורש פעולה.</Empty> : <>
    {alerts.some((a) => !a.read) && <button type="button" className="text-accent-ink font-semibold h-10" onClick={() => void act(async () => { for (const a of alerts.filter((x) => !x.read)) await mark(a, false); })}>סימון הכול כנקרא</button>}
    <ul>{alerts.map((a) => <AlertRow key={a.id} a={a} onDismiss={() => void act(() => mark(a, true))} onGo={() => { if (!a.read) void act(() => mark(a, false)); if (a.txIds?.length) open({ t: "txlist", title: a.title, ids: a.txIds }); else go(a.section as Screen); }} />)}</ul></>}
    <p className="text-sm text-ink3 mt-4">אילו התראות להציג בוחרים ב"הגדרות וחיבורים".</p></Sheet>;
}

export function ExplainSheet({ onClose }: { onClose(): void }) {
  const { o } = useStore(), s = o.safe;
  const H = ({ children }: { children: string }) => <h3 className="mt-7 mb-1 text-[17px]">{children}</h3>;
  return <Sheet title="איך זה חושב" onClose={onClose} wide>
    <p className="text-ink2">"בטוח להוציא" הוא הנמוך מבין שני מספרים: מה שהיתרה מאפשרת, ומה שהתקציב מאפשר. הכנסה נספרת רק אם אישרת אותה.</p>
    <div className="md:grid md:grid-cols-2 md:gap-10"><div><H>לפי היתרה</H>{s.cash === null ? <p className="text-ink2">אין יתרת בנק, ולכן אין חישוב.</p> : <><Lines lines={s.cashLines} /><p className="flex justify-between py-3 border-t-2 border-line font-semibold"><span>פנוי</span><Money v={s.cash} /></p><p className="text-[15px] text-ink2">זה מצב החשבון ביום הצפוף ביותר, {s.tightDay && longDay(s.tightDay)}, מתוך כל הימים עד {longDay(s.horizon)}. קנייה באשראי היום תרד לכל המאוחר עד אז.</p></>}</div>
      <div><H>לפי התקציב</H>{s.budgetLeft === null ? <p className="text-ink2">אין תקציב חודשי ואין הכנסה מאושרת, ולכן רק היתרה קובעת.</p> : <><Lines lines={s.budgetLines} /><p className="flex justify-between py-3 border-t-2 border-line font-semibold"><span>נשאר בתקציב</span><Money v={s.budgetLeft} /></p></>}</div></div>
    <p className="mt-4 text-[17px]">סכום יומי: <Money v={s.amount} /> חלקי {s.daysLeft} ימים = <strong><Money v={s.daily} /></strong></p>
    <H>שלוש תמונות שונות של אותו כסף</H>
    <dl className="space-y-3 text-ink2"><div><dt className="font-semibold text-ink">הוצאות: מה קניתי</dt><dd>כל עסקה ביום שבו קנית. החיוב המרוכז של חברת האשראי לא נספר, כי העסקאות שבתוכו כבר נספרו.</dd></div><div><dt className="font-semibold text-ink">תזרים: מה זז בבנק</dt><dd>רק מה שנכנס ויצא מהחשבון. כאן החיוב המרוכז כן נספר.</dd></div><div><dt className="font-semibold text-ink">התחייבויות: מה עוד ירד</dt><dd>עסקאות אשראי שעוד לא חויבו ותשלומים עתידיים.</dd></div></dl>
    <H>כללים נוספים</H>
    <ul className="space-y-2 text-ink2 list-disc ps-5"><li>עסקה בתשלומים נספרת בכל חודש לפי התשלום של אותו חודש.</li><li>זיכוי מקטין את ההוצאה בקטגוריה שלו.</li><li>העברה לחיסכון היא לא הוצאה. היא נספרת בנפרד.</li><li>אם ירד בבנק יותר ממה שיש בפירוט הכרטיס, ההפרש מופיע כ"אשראי ללא פירוט" ולא נעלם.</li><li>יתרה = היתרה האחרונה מהבנק ועוד התנועות המאושרות שאחריה.</li><li>"צפי לסוף החודש" כולל רק ודאי. "אומדן מלא" מוסיף הכנסות שזוהו לפי דפוס וקצב הוצאה ישירה מהחשבון.</li></ul></Sheet>;
}

export function Onboarding() {
  const { api, act, logout, auth } = useStore();
  type C = { on: boolean; name: string; inst: Institution; last4: string; day: string; limit: Agorot | null };
  const [bal, setBal] = useState<Agorot | null>(null), [bank4, setBank4] = useState(""), [cards, setCards] = useState<C[]>([{ on: true, name: "כאל", inst: "cal", last4: "", day: "10", limit: null }, { on: true, name: "MAX", inst: "max", last4: "", day: "10", limit: null }]), [reserve, setReserve] = useState<Agorot | null>(null), [target, setTarget] = useState<Agorot | null>(null), [busy, setBusy] = useState(false), { today, toast } = useStore();
  const set = (i: number, p: Partial<C>) => setCards(cards.map((c, k) => (k === i ? { ...c, ...p } : c)));
  const save = async () => {
    for (const c of cards.filter((x) => x.on)) { if (c.last4 && !/^\d{4}$/.test(c.last4)) return toast(`${c.name}: צריך בדיוק 4 ספרות`, "bad"); if (!/^\d{1,2}$/.test(c.day) || +c.day < 1 || +c.day > 31) return toast(`${c.name}: יום חיוב בין 1 ל-31`, "bad"); }
    if (bank4 && !/^\d{4}$/.test(bank4)) return toast("חשבון: צריך בדיוק 4 ספרות", "bad");
    setBusy(true); await act(async () => {
      const base = { creditLimit: null, overdraftLimit: null, billingDay: null, payFromId: null, externalId: null, archived: false }, bank = clientId();
      await api("POST", "c/accounts", { ...base, id: bank, type: "bank", institution: "mizrahi", name: "עו\"ש מזרחי טפחות", last4: bank4 || null });
      for (const c of cards.filter((x) => x.on)) await api("POST", "c/accounts", { ...base, type: "card", institution: c.inst, name: c.name, last4: c.last4 || null, billingDay: +c.day, creditLimit: c.limit, payFromId: bank });
      if (bal !== null) await api("POST", "c/snapshots", { accountId: bank, date: today, amount: bal, source: "manual", importId: null });
      await api("PATCH", "settings", { onboarded: true, reserve: Math.max(0, reserve ?? 0), savingsTarget: Math.max(0, target ?? 0) });
    }, "מוכן. עכשיו כדאי לייבא דף חשבון ראשון"); setBusy(false);
  };
  return <main className="mx-auto max-w-lg px-5 pt-[max(40px,env(safe-area-inset-top))] pb-16"><Logo size={44} /><h1 className="text-[28px] mt-5 leading-tight">{auth?.name ? `${auth.name}, מה יש בכיס?` : "מה יש בכיס?"}</h1><p className="text-ink2 mt-2">שתי דקות של הגדרה. מהכרטיסים צריך רק 4 ספרות אחרונות, כדי לשייך עסקאות. אל תזין כאן סיסמאות, מספר כרטיס מלא או CVV.</p>
    <Section title="מזרחי טפחות"><MoneyField label="היתרה עכשיו" value={bal} onChange={setBal} allowEmpty hint="כמו שמופיע באפליקציית הבנק. מינוס? כתוב עם סימן מינוס." /><Four label="4 ספרות אחרונות של החשבון (לא חובה)" v={bank4} set={setBank4} /></Section>
    {cards.map((c, i) => <section key={i} className="py-5 border-t border-line"><label className="flex items-center gap-3 text-[19px] font-semibold mb-3"><input type="checkbox" className="size-5 accent-[var(--btn)]" checked={c.on} onChange={(e) => set(i, { on: e.target.checked })} />{c.name}</label>{c.on && <><div className="grid grid-cols-2 gap-3"><Four label="4 ספרות אחרונות" v={c.last4} set={(v) => set(i, { last4: v })} /><Field label="יום חיוב בחודש">{(id) => <input id={id} className="field num" inputMode="numeric" value={c.day} onChange={(e) => set(i, { day: e.target.value })} />}</Field></div><MoneyField label="מסגרת אשראי (לא חובה)" value={c.limit} onChange={(v) => set(i, { limit: v })} allowEmpty /></>}</section>)}
    <button type="button" className="btn btn-sm btn-soft" onClick={() => setCards([...cards, { on: true, name: `כרטיס ${cards.length + 1}`, inst: "cal", last4: "", day: "10", limit: null }])}>כרטיס נוסף</button>
    <Section title="גבולות"><MoneyField label="רזרבה שלא נוגעים בה" value={reserve} onChange={setReserve} allowEmpty hint="תמיד תופחת מ'בטוח להוציא'" /><MoneyField label="כמה לחסוך בכל חודש" value={target} onChange={setTarget} allowEmpty /></Section>
    <button type="button" className="btn btn-main w-full" disabled={busy} onClick={() => void save()}>סיום</button><button type="button" className="btn w-full mt-2 text-ink2" onClick={() => void logout()}>התנתקות</button></main>;
}
export function Four({ label, v, set }: { label: string; v: string; set(v: string): void }) { return <Field label={label}>{(id) => <input id={id} className="field num" dir="ltr" inputMode="numeric" maxLength={4} autoComplete="off" value={v} onChange={(e) => set(e.target.value.replace(/\D/g, "").slice(0, 4))} />}</Field>; }
