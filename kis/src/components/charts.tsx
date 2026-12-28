"use client";
import { Table2, ChartColumn } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useStore } from "../client/store";
import { byCategory, type FlowEvent, type SpendRow } from "../lib/engine/core";
import { monthName, shortDay, weekday, longDay, type Day } from "../lib/dates";
import { type Agorot } from "../lib/money";
import { CatIcon, Money, Segmented } from "./ui";

const compact = (v: number) => { const s = v / 100, a = Math.abs(s); return a >= 1_000_000 ? `${+(s / 1_000_000).toFixed(1)}M` : a >= 100_000 ? `${Math.round(s / 1000)}K` : a >= 1000 ? `${+(s / 1000).toFixed(1)}K` : `${Math.round(s)}`; };
const MS = ["ינו'", "פבר'", "מרץ", "אפר'", "מאי", "יוני", "יולי", "אוג'", "ספט'", "אוק'", "נוב'", "דצמ'"], mShort = (ym: string) => MS[+ym.slice(5, 7) - 1] + "\u200f";
const tick = { fill: "var(--ink3)", fontSize: 12, fontFamily: "var(--font-sans)" };
const useY = () => { const { hidden } = useStore(); return { tickFormatter: hidden ? () => "•••" : compact, tick, axisLine: false, tickLine: false, width: 42, tickCount: 4 } as const; };
const grid = <CartesianGrid vertical={false} stroke="var(--line)" />;

export interface Col { label: string; money?: boolean }
export function ChartFrame({ title, note, legend, children, cols, rows, action }: { title: string; note?: ReactNode; legend?: { label: string; color: string; dash?: boolean }[]; children: ReactNode; cols: Col[]; rows: (string | number | null)[][]; action?: ReactNode }) {
  const [table, setTable] = useState(false);
  return <section className="py-6">
    <div className="flex items-start justify-between gap-2"><div><h3 className="text-[17px]">{title}</h3>{note && <p className="text-[15px] text-ink2 mt-0.5 max-w-[52ch]">{note}</p>}</div>
      <button type="button" className="iconbtn -mt-2 -me-2 shrink-0" aria-pressed={table} aria-label={table ? "הצגה כגרף" : "הצגה כטבלה"} title={table ? "גרף" : "טבלה"} onClick={() => setTable(!table)}>{table ? <ChartColumn className="size-[18px]" /> : <Table2 className="size-[18px]" />}</button></div>
    {action && <div className="mt-3">{action}</div>}
    {legend && legend.length > 1 && !table && <ul className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-sm text-ink2">{legend.map((l) => <li key={l.label} className="flex items-center gap-2"><span aria-hidden style={l.dash ? { borderTop: `2px dashed ${l.color}`, width: 16 } : { background: l.color, width: 10, height: 10, borderRadius: 3 }} />{l.label}</li>)}</ul>}
    <div className="mt-4">{table ? <div className="max-h-80 overflow-auto"><table className="w-full text-[15px]"><thead><tr>{cols.map((c) => <th key={c.label} scope="col" className="text-start font-normal text-ink3 pb-2 pe-3 sticky top-0 bg-bg">{c.label}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((v, j) => <td key={j} className="py-2 pe-3 num">{cols[j].money ? <Money v={v as number | null} /> : v}</td>)}</tr>)}</tbody></table></div> : children}</div>
  </section>;
}
function Tip({ title, rows }: { title: string; rows: { label: string; v: Agorot | null; color?: string }[] }) {
  return <div dir="rtl" className="rounded-xl bg-raised text-ink px-3 py-2.5 text-sm shadow-lg max-w-[250px]"><p className="text-ink2 mb-1">{title}</p>{rows.map((r, i) => <p key={i} className="flex justify-between gap-5"><span className="flex items-center gap-1.5 text-ink2">{r.color && <span aria-hidden className="w-2.5 h-0.5 rounded" style={{ background: r.color }} />}{r.label}</span><span className="font-semibold"><Money v={r.v} /></span></p>)}</div>;
}
interface TP<T> { active?: boolean; payload?: readonly { payload?: T }[] }
const Box = ({ h = 210, label, children }: { h?: number; label: string; children: ReactNode }) => <div dir="ltr" role="img" aria-label={label} style={{ height: h }} className="-mx-1"><ResponsiveContainer width="100%" height="100%">{children as never}</ResponsiveContainer></div>;

/** תחזית: קו ודאי מול קו שכולל הכנסות צפויות שלא אושרו */
export function FlowChart({ days, title = "תזרים עתידי" }: { days?: number; title?: string }) {
  const { o } = useStore(), [n, setN] = useState(String(days ?? 60)), k = +n;
  const by = new Map<Day, FlowEvent[]>(); for (const e of o.events) by.set(e.date, [...(by.get(e.date) ?? []), e]);
  const data = o.path.slice(0, k + 1).map((p, i) => ({ d: p.date, a: p.amount, b: o.pathExpected[i].amount })).map((x, i, all) => ({ ...x, line: x.a !== x.b || (all[i + 1] && all[i + 1].a !== all[i + 1].b) ? x.b : null })), differ = data.some((x) => x.a !== x.b), low = data.reduce((m, x) => (x.a < m.a ? x : m), data[0]), y = useY();
  if (!o.balance) return null;
  return <ChartFrame title={title} note={<>הנקודה הנמוכה: <strong className="text-ink font-semibold"><Money v={low.a} round /></strong> ב-{longDay(low.d)}</>} legend={differ ? [{ label: "לפי מה שאישרת", color: "var(--accent)" }, { label: "כולל הכנסות שזוהו ולא אושרו", color: "var(--pos-mark)", dash: true }] : undefined}
    cols={[{ label: "תאריך" }, { label: "אירוע" }, { label: "סכום", money: true }]} rows={o.events.slice(0, 80).map((e) => [shortDay(e.date), e.label + (e.certain ? "" : " (לא אושר)"), e.amount])}
    action={days ? undefined : <Segmented label="טווח תחזית" value={n} onChange={setN} options={[["30", "30 יום"], ["60", "60 יום"], ["90", "90 יום"]]} />}>
    <Box label={`תחזית יתרה ל-${k} ימים`}><ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>{grid}<XAxis dataKey="d" tickFormatter={shortDay} tick={tick} axisLine={false} tickLine={false} minTickGap={44} /><YAxis {...y} domain={["auto", "auto"]} />
      <ReferenceLine y={0} stroke="var(--neg)" strokeWidth={1} ifOverflow="hidden" />
      <Tooltip cursor={{ stroke: "var(--ink3)", strokeWidth: 1 }} isAnimationActive={false} content={(p) => { const x = (p as TP<(typeof data)[0]>).payload?.[0]?.payload; return p.active && x ? <Tip title={longDay(x.d)} rows={[{ label: "יתרה צפויה", v: x.a, color: "var(--accent)" }, ...(x.a !== x.b ? [{ label: "כולל לא מאושר", v: x.b, color: "var(--pos-mark)" }] : []), ...(by.get(x.d) ?? []).slice(0, 5).map((e) => ({ label: e.label, v: e.amount }))]} /> : null; }} />
      <Area dataKey="a" type="stepAfter" stroke="var(--accent)" strokeWidth={2} fill="var(--accent)" fillOpacity={0.1} dot={false} activeDot={{ r: 5, stroke: "var(--bg)", strokeWidth: 2 }} isAnimationActive={false} />
      {differ && <Line dataKey="line" type="stepAfter" stroke="var(--pos-mark)" strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 5, stroke: "var(--bg)", strokeWidth: 2 }} isAnimationActive={false} />}
    </ComposedChart></Box></ChartFrame>;
}

export function CategoryBars({ rows, limit = 7 }: { rows: SpendRow[]; limit?: number }) {
  const { cats, filter, setFilter } = useStore(), [all, setAll] = useState(false);
  const list = byCategory(rows).filter((c) => c.amount !== 0), total = list.reduce((s, c) => s + c.amount, 0), max = Math.max(1, ...list.map((c) => c.amount)), shown = all ? list : list.slice(0, limit), rest = list.slice(limit);
  return <ChartFrame title="הוצאות לפי קטגוריה" note={<>סך הכול <strong className="text-ink font-semibold"><Money v={total} round /></strong>. לחיצה על קטגוריה מסננת את כל המסך.</>} cols={[{ label: "קטגוריה" }, { label: "סכום", money: true }, { label: "חלק" }, { label: "עסקאות" }]} rows={list.map((c) => [cats.get(c.categoryId)?.name ?? "", c.amount, `${total > 0 ? Math.round((c.amount * 100) / total) : 0}%`, c.count])}>
    {!list.length ? <p className="text-ink2 py-3">אין הוצאות בתקופה הזו.</p> : <ul>{shown.map((c) => { const cat = cats.get(c.categoryId), on = filter.categoryId === c.categoryId; return <li key={c.categoryId}><button type="button" aria-pressed={on} onClick={() => setFilter({ ...filter, categoryId: on ? undefined : c.categoryId })} className="w-full py-2 text-start group"><span className="flex items-center gap-2.5"><span className="text-ink3"><CatIcon icon={cat?.icon ?? "tag"} /></span><span className="flex-1">{cat?.name}</span><Money v={c.amount} round className="num font-semibold" /><span className="num text-sm text-ink3 w-9 text-end">{total > 0 ? Math.round((c.amount * 100) / total) : 0}%</span></span><span className="block mt-1.5 h-2 ms-7"><span className="block h-full rounded-e-[4px] transition-[width] duration-500 group-hover:opacity-80" style={{ width: `${Math.max(1, (Math.max(0, c.amount) * 100) / max)}%`, background: "var(--accent)" }} /></span></button></li>; })}</ul>}
    {rest.length > 0 && <button type="button" className="mt-2 text-accent-ink font-semibold h-11" onClick={() => setAll(!all)}>{all ? "הצגת הגדולות בלבד" : `עוד ${rest.length} קטגוריות`}</button>}
  </ChartFrame>;
}

export function IncomeChart() {
  const { o, setPeriod, today } = useStore(), y = useY(), data = [...o.history].reverse().concat(o.month).map((m) => ({ ...m, label: monthName(m.ym) }));
  if (!data.some((d) => d.income || d.spend)) return null;
  return <ChartFrame title="הכנסות מול הוצאות" note={<>החודש, עד היום: {o.month.net >= 0 ? "עודף של " : "גירעון של "}<strong className="text-ink font-semibold"><Money v={Math.abs(o.month.net)} round /></strong></>} legend={[{ label: "הכנסות", color: "var(--pos-mark)" }, { label: "הוצאות", color: "var(--accent)" }]} cols={[{ label: "חודש" }, { label: "הכנסות", money: true }, { label: "הוצאות", money: true }, { label: "הפרש", money: true }]} rows={data.map((d) => [d.label, d.income, d.spend, d.net])}>
    <Box label="הכנסות והוצאות לפי חודש"><BarChart data={data} barGap={2} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} onClick={(e) => { const i = Number(e?.activeTooltipIndex); const d = data[i]; if (d) setPeriod({ kind: "month", offset: (+d.ym.slice(0, 4) - +today.slice(0, 4)) * 12 + (+d.ym.slice(5) - +today.slice(5, 7)), from: `${d.ym}-01`, to: monthEndOf(d.ym) }); }}>{grid}<XAxis dataKey="ym" tickFormatter={mShort} tick={tick} axisLine={false} tickLine={false} interval={0} /><YAxis {...y} />
      <Tooltip cursor={{ fill: "var(--raised)", opacity: 0.6 }} isAnimationActive={false} content={(p) => { const x = (p as TP<(typeof data)[0]>).payload?.[0]?.payload; return p.active && x ? <Tip title={x.label} rows={[{ label: "הכנסות", v: x.income, color: "var(--pos-mark)" }, { label: "הוצאות", v: x.spend, color: "var(--accent)" }, { label: "הפרש", v: x.net }]} /> : null; }} />
      <Bar isAnimationActive={false} dataKey="income" fill="var(--pos-mark)" radius={[4, 4, 0, 0]} maxBarSize={18} /><Bar isAnimationActive={false} dataKey="spend" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={18} /></BarChart></Box></ChartFrame>;
}
const monthEndOf = (ym: string) => `${ym}-${String(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate()).padStart(2, "0")}`;

export function TrendChart({ rows }: { rows: SpendRow[] }) {
  const { o, cats } = useStore(), [cat, setCat] = useState(""), y = useY(), months = [...o.history.map((h) => h.ym)].reverse().concat(o.ym);
  const data = months.map((ym) => ({ ym, label: monthName(ym), v: rows.filter((r) => r.date.startsWith(ym) && (!cat || r.categoryId === cat || cats.get(r.categoryId)?.parentId === cat)).reduce((s, r) => s + r.amount, 0) }));
  const full = data.slice(0, -1), avg = full.length ? Math.round(full.reduce((s, d) => s + d.v, 0) / full.length) : 0;
  if (months.length < 2) return null;
  return <ChartFrame title="מגמה חודשית" note={<>ממוצע לחודש מלא: <strong className="text-ink font-semibold"><Money v={avg} round /></strong>. החודש הנוכחי חלקי.</>} cols={[{ label: "חודש" }, { label: "הוצאות", money: true }]} rows={data.map((d) => [d.label, d.v])}
    action={<select aria-label="קטגוריה למגמה" className="field !h-10 !w-auto " value={cat} onChange={(e) => setCat(e.target.value)}><option value="">כל ההוצאות</option>{byCategory(rows).map((c) => <option key={c.categoryId} value={c.categoryId}>{cats.get(c.categoryId)?.name}</option>)}</select>}>
    <Box label="הוצאות לפי חודש"><ComposedChart data={data} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>{grid}<XAxis dataKey="ym" tickFormatter={mShort} tick={tick} axisLine={false} tickLine={false} interval={0} padding={{ left: 14, right: 6 }} /><YAxis {...y} domain={[0, "auto"]} />
      <Tooltip cursor={{ stroke: "var(--ink3)" }} isAnimationActive={false} content={(p) => { const x = (p as TP<(typeof data)[0]>).payload?.[0]?.payload; return p.active && x ? <Tip title={x.label} rows={[{ label: "הוצאות", v: x.v, color: "var(--accent)" }, { label: "מול הממוצע", v: x.v - avg }]} /> : null; }} />
      {avg > 0 && <ReferenceLine y={avg} stroke="var(--ink3)" strokeDasharray="4 4" strokeWidth={1.5} />}<Line isAnimationActive={false} dataKey="v" stroke="var(--accent)" strokeWidth={2} dot={{ r: 4, fill: "var(--accent)", stroke: "var(--bg)", strokeWidth: 2 }} activeDot={{ r: 6, stroke: "var(--bg)", strokeWidth: 2 }} /></ComposedChart></Box></ChartFrame>;
}

export function SavingsChart() {
  const { o, state } = useStore(), y = useY(), t = state.settings.savingsTarget, data = [...o.history].reverse().concat(o.month).map((m) => ({ ym: m.ym, label: monthName(m.ym), v: m.saved, rate: m.savingsRate }));
  if (!data.some((d) => d.v) && !t) return null;
  return <ChartFrame title="התקדמות בחיסכון" note={t ? <>היעד החודשי: <strong className="text-ink font-semibold"><Money v={t} round /></strong> (הקו המקווקו)</> : "עוד לא הוגדר יעד חודשי"} cols={[{ label: "חודש" }, { label: "נחסך", money: true }, { label: "אחוז מההכנסה" }]} rows={data.map((d) => [d.label, d.v, `${d.rate}%`])}>
    <Box h={180} label="סכום שנחסך בכל חודש"><BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>{grid}<XAxis dataKey="ym" tickFormatter={mShort} tick={tick} axisLine={false} tickLine={false} interval={0} /><YAxis {...y} domain={[0, (m: number) => Math.max(m, t * 1.1)]} />
      <Tooltip cursor={{ fill: "var(--raised)", opacity: 0.6 }} isAnimationActive={false} content={(p) => { const x = (p as TP<(typeof data)[0]>).payload?.[0]?.payload; return p.active && x ? <Tip title={`${x.label}, ${x.rate}% מההכנסה`} rows={[{ label: "נחסך", v: x.v, color: "var(--pos-mark)" }]} /> : null; }} />
      <Bar isAnimationActive={false} dataKey="v" fill="var(--pos-mark)" radius={[4, 4, 0, 0]} maxBarSize={24} />{t > 0 && <ReferenceLine y={t} stroke="var(--ink2)" strokeDasharray="4 4" strokeWidth={1.5} />}</BarChart></Box></ChartFrame>;
}

const DAYS = ["א'", "ב'", "ג'", "ד'", "ה'", "ו'", "שבת"].map((d) => d + "\u200f");
export function DailyChart({ rows }: { rows: SpendRow[] }) {
  const y = useY(), v = rows.filter((r) => !r.fixed && r.categoryId !== "unitemized"), data = DAYS.map((label, i) => { const x = v.filter((r) => weekday(r.date) === i); return { label, v: x.reduce((s, r) => s + r.amount, 0), n: x.length }; }), top = data.reduce((a, b) => (b.v > a.v ? b : a));
  if (!v.length) return null;
  return <ChartFrame title="דפוסי הוצאה בשבוע" note={<>הוצאות משתנות בתקופה שבחרת. היום היקר ביותר: יום {top.label}</>} cols={[{ label: "יום" }, { label: "סכום", money: true }, { label: "עסקאות" }]} rows={data.map((d) => [d.label, d.v, d.n])}>
    <Box h={180} label="הוצאות לפי יום בשבוע"><BarChart data={[...data].reverse()} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>{grid}<XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} /><YAxis {...y} />
      <Tooltip cursor={{ fill: "var(--raised)", opacity: 0.6 }} isAnimationActive={false} content={(p) => { const x = (p as TP<(typeof data)[0]>).payload?.[0]?.payload; return p.active && x ? <Tip title={`יום ${x.label}, ${x.n} עסקאות`} rows={[{ label: "הוצאות", v: x.v, color: "var(--accent)" }]} /> : null; }} />
      <Bar isAnimationActive={false} dataKey="v" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={24} /></BarChart></Box></ChartFrame>;
}

export function BalanceChart({ data, name }: { data: { date: Day; amount: Agorot }[]; name: string }) {
  const y = useY(); if (data.length < 2) return null;
  return <ChartFrame title="היסטוריית יתרה" note={`${name}, מחושב מצילומי היתרה ומהתנועות`} cols={[{ label: "תאריך" }, { label: "יתרה", money: true }]} rows={[...data].reverse().map((d) => [shortDay(d.date), d.amount])}>
    <Box label="יתרת הבנק לאורך זמן"><ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>{grid}<XAxis dataKey="date" tickFormatter={shortDay} tick={tick} axisLine={false} tickLine={false} minTickGap={44} /><YAxis {...y} domain={["auto", "auto"]} /><ReferenceLine y={0} stroke="var(--neg)" ifOverflow="hidden" />
      <Tooltip cursor={{ stroke: "var(--ink3)" }} isAnimationActive={false} content={(p) => { const x = (p as TP<(typeof data)[0]>).payload?.[0]?.payload; return p.active && x ? <Tip title={longDay(x.date)} rows={[{ label: "יתרה", v: x.amount, color: "var(--accent)" }]} /> : null; }} />
      <Area dataKey="amount" type="stepAfter" stroke="var(--accent)" strokeWidth={2} fill="var(--accent)" fillOpacity={0.1} dot={false} activeDot={{ r: 5, stroke: "var(--bg)", strokeWidth: 2 }} isAnimationActive={false} /></ComposedChart></Box></ChartFrame>;
}
export function CreditHistory() {
  const { o, state } = useStore(), [card, setCard] = useState(""), y = useY(), cards = state.accounts.filter((a) => a.type === "card" && !a.archived), cur = cards.find((c) => c.id === card) ?? cards[0];
  if (!cur) return null; const data = o.charges.filter((c) => c.accountId === cur.id).slice(-9).map((c) => ({ d: c.date, label: shortDay(c.date), v: -c.amount, s: c.settled }));
  if (!data.length) return null;
  return <ChartFrame title="חיובי אשראי לפי מועד" note="החיובים הבאים כוללים רק מה שכבר ידוע ותשלומים עתידיים" legend={[{ label: "כבר ירד", color: "var(--accent)" }, { label: "עוד ירד", color: "color-mix(in oklab, var(--accent) 45%, var(--bg))" }]} cols={[{ label: "מועד" }, { label: "סכום", money: true }, { label: "מצב" }]} rows={data.map((d) => [d.label, d.v, d.s ? "ירד" : "עתידי"])} action={cards.length > 1 && <Segmented label="כרטיס" value={cur.id} onChange={setCard} options={cards.map((c) => [c.id, c.name])} />}>
    <Box h={180} label={`חיובים חודשיים, ${cur.name}`}><BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>{grid}<XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} /><YAxis {...y} />
      <Tooltip cursor={{ fill: "var(--raised)", opacity: 0.6 }} isAnimationActive={false} content={(p) => { const x = (p as TP<(typeof data)[0]>).payload?.[0]?.payload; return p.active && x ? <Tip title={`${longDay(x.d)}, ${x.s ? "ירד" : "עתידי"}`} rows={[{ label: "חיוב", v: x.v, color: "var(--accent)" }]} /> : null; }} />
      <Bar isAnimationActive={false} dataKey="v" maxBarSize={24} shape={(p: unknown) => { const q = p as { x: number; y: number; width: number; height: number; payload: { s: boolean } }; const h = Math.max(0, q.height), r = Math.min(4, h); return <path d={`M${q.x},${q.y + h}v${-(h - r)}q0,${-r} ${r},${-r}h${q.width - 2 * r}q${r},0 ${r},${r}v${h - r}z`} fill="var(--accent)" fillOpacity={q.payload.s ? 1 : 0.45} />; }} /></BarChart></Box></ChartFrame>;
}
