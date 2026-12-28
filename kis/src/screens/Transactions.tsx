"use client";
import { FileUp, Search, Smartphone } from "lucide-react";
import { useMemo, useState } from "react";
import { useNav } from "../client/nav";
import { clientId, useStore } from "../client/store";
import { FilterBar } from "../components/filters";
import { CategoryOptions, CatIcon, Confirm, Empty, Field, Money, MoneyField, Segmented, Select, Sheet, Toggle } from "../components/ui";
import { classify, normMerchant } from "../lib/categories";
import { diffDays, isDay, longDay, nextBilling, relDay, addMonths } from "../lib/dates";
import { bankDate, matchesFilter } from "../lib/engine/core";
import { splitInstallments, sum, type Agorot } from "../lib/money";
import { KIND_LABELS, STATUS_LABELS, type Tx, type TxKind } from "../lib/types";

export function TxRow({ t, onClick }: { t: Tx; onClick(): void }) {
  const { cats, ctx } = useStore(), c = cats.get(t.categoryId ?? "other"), a = ctx.accounts.get(t.accountId), neutral = t.kind === "card_debit" || t.kind === "transfer" || t.kind === "savings";
  const meta = [neutral ? KIND_LABELS[t.kind] : c?.name, a?.name, t.instTotal && t.instTotal > 1 ? `תשלום ${t.instNo} מתוך ${t.instTotal}` : null].filter(Boolean).join(" · ");
  return <button type="button" onClick={onClick} className={`w-full flex items-center gap-3.5 py-3 text-start ${t.status === "cancelled" ? "opacity-50 line-through" : ""}`}><span className="text-ink3 shrink-0"><CatIcon icon={neutral ? (t.kind === "savings" ? "piggy" : t.kind === "card_debit" ? "card" : "repeat") : c?.icon ?? "tag"} className="size-5" /></span>
    <span className="flex-1 min-w-0"><span className="block truncate">{t.merchant}</span><span className="block text-sm text-ink3 truncate">{meta}</span>{t.status !== "confirmed" && t.status !== "cancelled" && <span className="block text-sm text-warn">{STATUS_LABELS[t.status]}</span>}</span>
    <span className="text-end shrink-0">{t.amount === 0 && t.origAmount ? <span className="num text-ink2" dir="ltr">{(t.origAmount / 100).toFixed(2)} {t.origCurrency}</span> : <Money v={t.amount} sign={t.amount > 0} className={`num font-semibold ${t.amount > 0 && !neutral ? "text-pos" : ""}`} />}{t.origCurrency && t.origCurrency !== "ILS" && t.origAmount && t.amount !== 0 && <span className="block text-sm text-ink3 num" dir="ltr">{(Math.abs(t.origAmount) / 100).toFixed(2)} {t.origCurrency}</span>}</span></button>;
}
export function TxListSheet({ title, ids, onClose }: { title: string; ids: string[]; onClose(): void }) {
  const { state } = useStore(), { open } = useNav(), set = new Set(ids), list = state.transactions.filter((t) => set.has(t.id)).sort((a, b) => (a.purchaseDate < b.purchaseDate ? 1 : -1));
  return <Sheet title={title} onClose={onClose}><p className="flex justify-between text-ink2 pb-2"><span>{list.length === 1 ? "תנועה אחת" : `${list.length} תנועות`}</span><Money v={sum(list.map((t) => t.amount))} className="num" /></p>{!list.length && <Empty title="אין תנועות מפורטות">הסכום מורכב מתשלומים עתידיים שעוד לא הופיעו בדף.</Empty>}<ul className="divide-y divide-line">{list.map((t) => <li key={t.id}><span className="block pt-2 -mb-1.5 text-sm text-ink3">{longDay(t.purchaseDate)}</span><TxRow t={t} onClick={() => open({ t: "tx", tx: t })} /></li>)}</ul></Sheet>;
}
function Review() {
  const { state, act, api, ctx } = useStore(), { open } = useNav(), list = state.transactions.filter((t) => t.review && t.status !== "cancelled"), [i, setI] = useState(0);
  if (!list.length) return null; const t = list[Math.min(i, list.length - 1)], old = t.matchId ? state.transactions.find((x) => x.id === t.matchId) : undefined;
  const Card = ({ x, l }: { x: Tx; l: string }) => <button type="button" className="text-start py-2 flex-1 min-w-0" onClick={() => open({ t: "tx", tx: x })}><span className="block text-sm text-ink3">{l}</span><span className="block truncate font-semibold">{x.merchant}</span><Money v={x.amount} className="num" /><span className="block text-sm text-ink2">{longDay(x.purchaseDate)}, {ctx.accounts.get(x.accountId)?.name}</span></button>;
  return <section className="my-4 rounded-2xl bg-surface p-4 border border-line" aria-label="תנועות לבדיקה"><div className="flex justify-between"><h2 className="text-[17px]">לא בטוח, צריך אותך</h2><span className="text-ink3 num">{Math.min(i, list.length - 1) + 1}/{list.length}</span></div><p className="text-[15px] text-ink2 mt-1">{t.review}</p>
    <div className="flex gap-5 mt-2"><Card x={t} l="התנועה החדשה" />{old && <Card x={old} l="הרישום הקיים" />}</div>
    <div className="flex flex-wrap gap-2 mt-3">{old ? <><button type="button" className="btn btn-sm btn-main" onClick={() => void act(() => api("POST", `review/${t.id}`, { action: "same" }), "אוחדו לרישום אחד")}>אותה עסקה</button><button type="button" className="btn btn-sm btn-soft" onClick={() => void act(() => api("POST", `review/${t.id}`, { action: "different" }), "נשארו שתי עסקאות")}>שתי עסקאות שונות</button></> : <button type="button" className="btn btn-sm btn-main" onClick={() => void act(() => api("POST", `review/${t.id}`, { action: "different" }), "סומן כתקין")}>תקין</button>}{list.length > 1 && <button type="button" className="btn btn-sm text-ink2" onClick={() => setI((i + 1) % list.length)}>אחר כך</button>}</div></section>;
}
export function TransactionsScreen() {
  const { state, ctx, today, fullFilter } = useStore(), { open } = useNav(), [q, setQ] = useState(""), [view, setView] = useState<"all" | "spend" | "in" | "bank">("all"), [n, setN] = useState(80);
  const list = useMemo(() => { const k = normMerchant(q); return state.transactions.filter((t) => {
    const date = view === "bank" ? bankDate(t) : t.purchaseDate, bank = ctx.accounts.get(t.accountId)?.type === "bank";
    if (!matchesFilter(ctx, fullFilter, { date, accountId: t.accountId, categoryId: t.categoryId ?? "other", merchant: t.merchant })) return false;
    if (view === "spend" && !["expense", "refund", "fee", "cash"].includes(t.kind)) return false; if (view === "in" && t.kind !== "income") return false; if (view === "bank" && !bank) return false;
    return !k || normMerchant(`${t.merchant} ${t.note ?? ""}`).includes(k) || (/^\d/.test(q) && (Math.abs(t.amount) / 100).toFixed(2).startsWith(q.replace(/,/g, ""))); }).sort((a, b) => (a.purchaseDate + (a.time ?? "") < b.purchaseDate + (b.time ?? "") ? 1 : -1)); }, [state.transactions, ctx, fullFilter, q, view]);
  const live = list.filter((t) => t.status !== "cancelled"), shown = list.slice(0, n), groups = [...new Set(shown.map((t) => t.purchaseDate))];
  if (!state.transactions.length) return <Empty title="אין עדיין תנועות" action={<div className="flex flex-wrap gap-3"><button type="button" className="btn btn-main" onClick={() => open({ t: "import" })}><FileUp className="size-5" aria-hidden />ייבוא קובץ</button><button type="button" className="btn btn-soft" onClick={() => open({ t: "applepay" })}><Smartphone className="size-5" aria-hidden />חיבור Apple Pay</button></div>}>הדרך המהירה: להוריד קובץ Excel מאתר הבנק ומאתרי הכרטיסים ולייבא אותו כאן. הקובץ נקרא במכשיר שלך.</Empty>;
  return <div className="max-w-3xl"><Review /><FilterBar />
    <div className="flex gap-2 mt-2"><label className="relative flex-1"><span className="sr-only">חיפוש</span><Search className="size-[18px] absolute start-3.5 top-1/2 -translate-y-1/2 text-ink3" aria-hidden /><input type="search" className="field !ps-10" placeholder="בית עסק, הערה או סכום" value={q} onChange={(e) => setQ(e.target.value)} /></label><button type="button" className="btn btn-soft !px-3.5" onClick={() => open({ t: "import" })}><FileUp className="size-5" aria-hidden />ייבוא</button></div>
    <div className="mt-3"><Segmented label="סוג תנועות" value={view} onChange={setView} options={[["all", "הכול"], ["spend", "הוצאות"], ["in", "הכנסות"], ["bank", "תזרים בנק"]]} /></div>
    <p className="flex justify-between text-[15px] text-ink2 mt-4"><span>{live.length === 1 ? "תנועה אחת" : `${live.length} תנועות`}</span>{view !== "all" && <Money v={sum(live.map((t) => t.amount))} className="num" />}</p>
    {!list.length && <Empty title="אין תנועות כאלה">כדאי לבדוק את התקופה והסינון.</Empty>}
    {groups.map((d) => { const g = shown.filter((t) => t.purchaseDate === d); return <section key={d} className="mt-5"><h2 className="text-[15px] text-ink3 font-normal pb-1 border-b border-line">{relDay(d, today)}</h2><ul className="divide-y divide-line">{g.map((t) => <li key={t.id}><TxRow t={t} onClick={() => open({ t: "tx", tx: t })} /></li>)}</ul></section>; })}
    {list.length > n && <button type="button" className="btn btn-soft w-full mt-6" onClick={() => setN(n + 150)}>עוד תנועות ({list.length - n})</button>}</div>;
}

export function TxSheet({ tx, onClose }: { tx?: Tx; onClose(): void }) {
  const { state, today, addTx, act, api, cats, ctx } = useStore(), cur = tx ? state.transactions.find((t) => t.id === tx.id) ?? tx : undefined;
  const accs = state.accounts.filter((a) => !a.archived || a.id === cur?.accountId), last = [...state.transactions].reverse().find((t) => t.source === "manual")?.accountId;
  const [amount, setAmount] = useState<Agorot | null>(cur ? Math.abs(cur.amount) : null), [kind, setKind] = useState<TxKind>(cur?.kind ?? "expense"), [merchant, setMerchant] = useState(cur?.merchant ?? ""), [accountId, setAcc] = useState(cur?.accountId ?? last ?? accs.find((a) => a.type === "card")?.id ?? accs[0]?.id ?? ""), [date, setDate] = useState(cur?.purchaseDate ?? today), [cat, setCat] = useState(cur?.categoryId ?? ""), [note, setNote] = useState(cur?.note ?? ""), [inst, setInst] = useState("1"), [all, setAll] = useState(true), [busy, setBusy] = useState(false), [del, setDel] = useState(false), [err, setErr] = useState<string | null>(null), [fixed, setFixed] = useState(cur?.fixed ?? null);
  const official = !!cur && (cur.importId !== null || cur.source === "import" || cur.source === "sync" || cur.source === "demo"), acc = ctx.accounts.get(accountId), auto = classify(merchant, -1, acc?.type ?? "card", state.rules).categoryId, eff = cat || auto, same = cur ? state.transactions.filter((t) => normMerchant(t.merchant) === normMerchant(cur.merchant)).length : 0;
  if (!accs.length) return <Sheet title="תנועה חדשה" onClose={onClose}><Empty title="קודם צריך חשבון או כרטיס">אפשר להוסיף במסך "חשבון ואשראי".</Empty></Sheet>;
  const save = async () => {
    setErr(null);
    if (!official) { if (!amount) return setErr("חסר סכום"); if (!merchant.trim()) return setErr("חסר תיאור"); if (!isDay(date)) return setErr("תאריך לא תקין"); }
    setBusy(true); let ok = true;
    if (!cur) {
      const n = kind === "expense" && acc?.type === "card" ? Math.max(1, Math.min(60, +inst || 1)) : 1, signed = (kind === "income" || kind === "refund" ? 1 : -1) * Math.abs(amount!), first = splitInstallments(signed, n)[0], bill = acc?.type === "card" && acc.billingDay ? nextBilling(date, acc.billingDay) : null;
      ok = await addTx({ id: clientId(), accountId, kind, status: "confirmed", amount: first, origAmount: n > 1 ? signed : null, origCurrency: n > 1 ? "ILS" : null, purchaseDate: date, postingDate: null, billingDate: bill, billingEstimated: true, time: null, merchant: merchant.trim(), note: note.trim() || null, categoryId: kind === "income" ? "income" : kind === "savings" ? "savings" : eff, categorySource: cat ? "manual" : "auto", instNo: n > 1 ? 1 : null, instTotal: n > 1 ? n : null, source: "manual", externalId: null, reference: null, importId: null, fixed, review: null, matchId: null, createdAt: new Date().toISOString() });
    } else ok = await act(async () => {
      const p: Record<string, unknown> = { note: note.trim() || null, fixed }; if (kind !== cur.kind) p.kind = kind;
      if (!official) { const sign = kind === "income" || kind === "refund" ? 1 : -1; Object.assign(p, { merchant: merchant.trim(), accountId, purchaseDate: date, amount: sign * Math.abs(amount!) }); if (date !== cur.purchaseDate || accountId !== cur.accountId) Object.assign(p, { billingDate: acc?.type === "card" && acc.billingDay ? nextBilling(date, acc.billingDay) : null, billingEstimated: true }); }
      await api("PATCH", `c/transactions/${cur.id}`, p); if (cat && cat !== cur.categoryId) await api("POST", "learn", { txId: cur.id, categoryId: cat, all });
    }, cat && cur && cat !== cur.categoryId && all ? "עודכן, וכיס יזכור את זה להבא" : "נשמר");
    setBusy(false); if (ok) onClose();
  };
  const kinds: [TxKind, string][] = [["expense", "הוצאה"], ["income", "הכנסה"], ["refund", "זיכוי"], ["savings", "חיסכון"], ["transfer", "העברה"]];
  return <Sheet title={cur ? "פרטי תנועה" : "תנועה חדשה"} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); void save(); }}>
    {official && cur ? <div className="mb-5"><p className="text-[34px] font-semibold leading-tight"><Money v={cur.amount} sign={cur.amount > 0} /></p><p className="text-[19px]">{cur.merchant}</p><dl className="mt-3 text-[15px] divide-y divide-line">{([["תאריך עסקה", longDay(cur.purchaseDate) + (cur.time ? `, ${cur.time}` : "")], ["תאריך ערך", cur.postingDate && longDay(cur.postingDate)], ["ירד בבנק", cur.billingDate && `${longDay(cur.billingDate)}${cur.billingEstimated ? " (משוער)" : ""}`], ["חשבון", acc?.name], ["תשלומים", cur.instTotal && `${cur.instNo} מתוך ${cur.instTotal}`], ["סכום מקורי", cur.origAmount && cur.origCurrency !== "ILS" && `${(Math.abs(cur.origAmount) / 100).toFixed(2)} ${cur.origCurrency}`], ["מצב", STATUS_LABELS[cur.status]], ["אסמכתה", cur.reference]] as [string, string | null | false | undefined][]).filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-ink3">{k}</dt><dd>{v}</dd></div>)}</dl></div>
      : <><div className="mb-4"><Segmented label="סוג" value={kind} onChange={setKind} options={kinds} /></div><MoneyField label={acc?.type === "card" && +inst > 1 && !cur ? "סכום כולל לפני חלוקה" : "סכום"} value={amount} onChange={setAmount} autoFocus={!cur} />
        <Field label="בית עסק או תיאור">{(id) => <input id={id} className="field" value={merchant} onChange={(e) => setMerchant(e.target.value)} maxLength={200} list="merchants" autoComplete="off" />}</Field><datalist id="merchants">{[...new Set(state.transactions.slice(-300).map((t) => t.merchant))].slice(0, 80).map((m) => <option key={m} value={m} />)}</datalist>
        <div className="grid grid-cols-2 gap-3"><Select label="שולם מ" value={accountId} onChange={setAcc}>{accs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select><Field label="תאריך">{(id) => <input id={id} type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />}</Field></div>
        {!cur && kind === "expense" && acc?.type === "card" && <Field label="מספר תשלומים" hint={+inst > 1 && amount ? <>התשלום הראשון: <Money v={splitInstallments(amount, Math.min(60, +inst))[0]} />, האחרון ב-{longDay(addMonths(date, +inst))}</> : undefined}>{(id) => <input id={id} className="field num" inputMode="numeric" value={inst} onChange={(e) => setInst(e.target.value.replace(/\D/g, "").slice(0, 2))} />}</Field>}</>}
    {(kind === "expense" || kind === "refund" || kind === "cash" || kind === "fee") && <Select label="קטגוריה" value={eff} onChange={setCat} hint={!cat && merchant ? "זוהתה אוטומטית" : undefined}><CategoryOptions exclude={["income"]} /></Select>}
    {cur && cat && cat !== cur.categoryId && <Toggle on={all} onChange={setAll} label={`תמיד לסווג כך את "${cur.merchant}"`} hint={same > 1 ? `יעודכנו גם ${same - 1} תנועות קודמות` : undefined} />}
    {official && <Select label="איך לספור" value={kind} onChange={(v) => setKind(v as TxKind)}>{Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
    {kind === "expense" && <Toggle on={fixed ?? !!cats.get(eff)?.fixed} onChange={setFixed} label="הוצאה קבועה" hint="קבועות לא נכנסות לתקציב היומי" />}
    <Field label="הערה">{(id) => <input id={id} className="field" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}</Field>
    {err && <p role="alert" className="text-neg mb-3">{err}</p>}
    {cur && diffDays(cur.purchaseDate, today) > 0 && <p className="text-sm text-ink3 mb-3">תנועה עתידית: תיכנס ליתרה רק כשיגיע התאריך.</p>}
    <button className="btn btn-main w-full" disabled={busy}>שמירה</button></form>
    {cur && <div className="flex gap-3 mt-3">{cur.status !== "confirmed" && <button type="button" className="btn btn-soft flex-1" onClick={() => void act(() => api("PATCH", `c/transactions/${cur.id}`, { status: "confirmed" }), "אושרה").then((k) => k && onClose())}>{cur.status === "cancelled" ? "שחזור" : "אישור ידני"}</button>}{cur.status !== "cancelled" && <button type="button" className="btn btn-soft flex-1" onClick={() => void act(() => api("PATCH", `c/transactions/${cur.id}`, { status: "cancelled" }), "סומנה כמבוטלת").then((k) => k && onClose())}>העסקה בוטלה</button>}<button type="button" className="btn btn-bad" onClick={() => setDel(true)}>מחיקה</button></div>}
    {del && cur && <Confirm bad title="מחיקת תנועה" text={official ? "התנועה הגיעה מדף רשמי. אם היא באמת קרתה, עדיף לסמן אותה כמבוטלת או לשנות איך לספור אותה. ייבוא חוזר של אותו דף יחזיר אותה." : "התנועה תימחק לצמיתות."} action="מחיקה" onClose={() => setDel(false)} onYes={async () => { if (await act(() => api("DELETE", `c/transactions/${cur.id}`), "נמחקה")) onClose(); }} />}
  </Sheet>;
}
