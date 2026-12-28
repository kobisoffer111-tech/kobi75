"use client";
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { makePeriod, periodLabel, useStore, type PeriodKind } from "../client/store";
import { INSTITUTIONS, type Institution } from "../lib/types";
import { CategoryOptions, Field, Segmented, Select, Sheet } from "./ui";

export function FilterBar() {
  const { period, setPeriod, filter, setFilter, today, cats, state } = useStore(), [open, setOpen] = useState(false);
  const chips = [filter.accountId && ["accountId", state.accounts.find((a) => a.id === filter.accountId)?.name], filter.institution && ["institution", INSTITUTIONS[filter.institution]], filter.categoryId && ["categoryId", cats.get(filter.categoryId)?.name], filter.merchant && ["merchant", filter.merchant]].filter(Boolean) as [string, string][];
  const step = (n: number) => setPeriod(makePeriod(period.kind, period.offset + n, today));
  return <div className="py-2"><div className="flex items-center gap-1">
    {period.kind !== "custom" && <button type="button" className="iconbtn" aria-label="התקופה הקודמת" onClick={() => step(-1)}><ChevronRight className="size-5" /></button>}
    <button type="button" onClick={() => setOpen(true)} className="flex-1 h-11 rounded-xl hover:bg-raised font-semibold">{periodLabel(period)}</button>
    {period.kind !== "custom" && <button type="button" className="iconbtn disabled:opacity-30" aria-label="התקופה הבאה" disabled={period.offset >= 0} onClick={() => step(1)}><ChevronLeft className="size-5" /></button>}
    <button type="button" className={`iconbtn ${chips.length ? "!text-accent-ink bg-accent-soft" : ""}`} aria-label="סינון" onClick={() => setOpen(true)}><SlidersHorizontal className="size-5" /></button></div>
    {chips.length > 0 && <ul className="flex flex-wrap gap-2 mt-2">{chips.map(([k, l]) => <li key={k}><button type="button" className="h-9 ps-3 pe-2 rounded-full bg-accent-soft text-accent-ink text-[15px] inline-flex items-center gap-1.5" onClick={() => setFilter({ ...filter, [k]: undefined })} aria-label={`הסרת הסינון ${l}`}>{l}<X className="size-4" /></button></li>)}</ul>}
    {open && <FilterSheet onClose={() => setOpen(false)} />}</div>;
}
function FilterSheet({ onClose }: { onClose(): void }) {
  const { period, setPeriod, filter, setFilter, today, state } = useStore();
  const [a, setA] = useState(period.from), [b, setB] = useState(period.to), bad = period.kind === "custom" && a > b;
  const range = (x: string, y: string) => { setA(x); setB(y); if (x && y && x <= y) setPeriod({ kind: "custom", offset: 0, from: x, to: y }); };
  return <Sheet title="תקופה וסינון" onClose={onClose}>
    <div className="mb-4"><Segmented label="סוג תקופה" value={period.kind} onChange={(k: PeriodKind) => { const p = makePeriod(k, 0, today); setPeriod(p); setA(p.from); setB(p.to); }} options={[["day", "יום"], ["week", "שבוע"], ["month", "חודש"], ["quarter", "רבעון"], ["year", "שנה"], ["custom", "טווח"]]} /></div>
    {period.kind === "custom" && <div className="grid grid-cols-2 gap-3"><Field label="מתאריך" error={bad ? "ההתחלה אחרי הסוף" : null}>{(id) => <input id={id} type="date" className="field" value={a} onChange={(e) => range(e.target.value, b)} />}</Field><Field label="עד תאריך">{(id) => <input id={id} type="date" className="field" value={b} onChange={(e) => range(a, e.target.value)} />}</Field></div>}
    <Select label="חשבון או כרטיס" value={filter.accountId ?? ""} onChange={(v) => setFilter({ ...filter, accountId: v || undefined })}><option value="">הכול</option>{state.accounts.map((x) => <option key={x.id} value={x.id}>{x.name}{x.last4 ? ` (${x.last4})` : ""}</option>)}</Select>
    <Select label="מוסד" value={filter.institution ?? ""} onChange={(v) => setFilter({ ...filter, institution: (v || undefined) as Institution | undefined })}><option value="">הכול</option>{Object.entries(INSTITUTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
    <Select label="קטגוריה" value={filter.categoryId ?? ""} onChange={(v) => setFilter({ ...filter, categoryId: v || undefined })}><option value="">הכול</option><CategoryOptions /></Select>
    <Field label="בית עסק">{(id) => <input id={id} className="field" value={filter.merchant ?? ""} placeholder="למשל שופרסל" onChange={(e) => setFilter({ ...filter, merchant: e.target.value || undefined })} />}</Field>
    <div className="flex gap-3 mt-2"><button type="button" className="btn btn-main flex-1" onClick={onClose}>הצגה</button><button type="button" className="btn btn-soft" onClick={() => { setFilter({}); setPeriod(makePeriod("month", 0, today)); }}>איפוס</button></div></Sheet>;
}
