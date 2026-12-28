import { addDays, todayIL } from "../../lib/dates";
import { commitPlan, planImport, type InRow } from "../../lib/import/match";
import type { Account, ReconcileReport, Snapshot } from "../../lib/types";
import { decrypt, newId } from "../crypto";
import type { Db } from "../db";
import { audit, bump, insert, loadState, update } from "../store";
import { fetchAll, FINANCY_URLS, SyncError, type FinancyCreds, type FinancyUrls } from "./financy";

export async function runSync(db: Db, userId: string, connId: string, now = new Date(), urls: FinancyUrls = FINANCY_URLS): Promise<{ added: number; merged: number; flagged: number; report: ReconcileReport }> {
  const today = todayIL(now), iso = now.toISOString();
  const conn = await db.asUser(userId, async (q) => (await q.query<{ secret_enc: string; last_sync_at: unknown }>("UPDATE connections SET last_attempt_at = $3 WHERE user_id = $1 AND id = $2 RETURNING secret_enc, last_sync_at", [userId, connId, iso]))[0]);
  if (!conn) throw new Error("חיבור לא קיים");
  try {
    const creds = JSON.parse(decrypt(userId, "connections.secret", conn.secret_enc)) as FinancyCreds;
    const from = addDays(today, conn.last_sync_at ? -75 : -365);
    const data = await fetchAll(creds, from, today, urls); // כל הרשת לפני שנוגעים במסד
    return await db.asUser(userId, async (q) => {
      await q.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
      let state = await loadState(q, userId);
      const rows: InRow[] = [], snaps: Snapshot[] = [], seen = new Map<string, Set<string>>();
      for (const a of data.accounts) {
        let acc = state.accounts.find((x) => x.externalId === a.remote.externalId) ?? state.accounts.find((x) => !x.externalId && x.type === a.remote.type && x.institution === a.remote.institution && (!x.last4 || !a.remote.last4 || x.last4 === a.remote.last4));
        if (!acc) {
          acc = { id: newId(), type: a.remote.type, institution: a.remote.institution, name: a.remote.name.slice(0, 60), last4: a.remote.last4, creditLimit: null, overdraftLimit: null, billingDay: null, payFromId: null, externalId: a.remote.externalId, archived: false, createdAt: iso } satisfies Account;
          await insert(q, userId, "accounts", [acc as never]); state = { ...state, accounts: [...state.accounts, acc] };
        } else if (!acc.externalId) { await update(q, userId, "accounts", acc.id, { externalId: a.remote.externalId, last4: acc.last4 ?? a.remote.last4 }); acc.externalId = a.remote.externalId; }
        if (acc.type === "savings") continue;
        rows.push(...a.rows.map((r) => ({ ...r, accountId: acc.id })));
        seen.set(acc.id, new Set(a.rows.map((r) => r.externalId!)));
        if (acc.type === "bank" && a.remote.balance !== null) snaps.push({ id: newId(), accountId: acc.id, date: today, amount: a.remote.balance, source: "sync", importId: null, createdAt: iso });
      }
      const importId = newId(), c = commitPlan(planImport(rows, state), state, { importId, now: iso, source: "sync", id: newId, today });
      // רשומה זמנית שהבנק הפסיק להחזיר: מסומנת כמבוטלת, לא נמחקת
      const gone = state.transactions.filter((t) => t.source === "sync" && t.status !== "cancelled" && t.externalId && t.purchaseDate >= from && seen.has(t.accountId) && !seen.get(t.accountId)!.has(t.externalId) && !c.update.some((u) => u.id === t.id));
      for (const t of gone) await update(q, userId, "transactions", t.id, { status: "cancelled", note: [t.note, "הוסרה על ידי הבנק בסנכרון"].filter(Boolean).join(" · ") });
      // סטטוס שהתעדכן אצל אותו מזהה (ממתינה שהפכה למאושרת מטופלת כמיזוג ב-planImport)
      const stale = new Map(state.transactions.filter((t) => t.externalId && t.source === "sync").map((t) => [t.externalId!, t]));
      for (const r of rows) { const t = stale.get(r.externalId!); if (t && !c.update.some((u) => u.id === t.id) && t.status !== "cancelled" && (t.amount !== r.amount || t.billingDate !== r.billingDate || (t.status === "pending") !== r.pending)) await update(q, userId, "transactions", t.id, { amount: r.amount, status: r.pending ? "pending" : "confirmed", ...(r.billingDate ? { billingDate: r.billingDate, billingEstimated: false } : {}) }); }
      if (c.insert.length || c.update.length) await insert(q, userId, "imports", [{ id: importId, profile: "financy", fileName: "סנכרון Financy", rowCount: rows.length, ...c.counts, report: c.report, undo: { merged: c.before }, undoneAt: null, createdAt: iso }]);
      await insert(q, userId, "transactions", c.insert as never); for (const t of c.update) { const { id, createdAt, ...rest } = t; void createdAt; await update(q, userId, "transactions", id, rest as never); }
      for (const s of snaps) await q.query("DELETE FROM balance_snapshots WHERE user_id = $1 AND account_id = $2 AND date = $3 AND source = 'sync'", [userId, s.accountId, s.date]);
      await insert(q, userId, "snapshots", snaps as never);
      await q.query("UPDATE connections SET status = 'active', last_sync_at = $3, last_error = NULL, detail = $4 WHERE user_id = $1 AND id = $2", [userId, connId, iso, JSON.stringify(data.detail)]);
      if (data.skipped.length) c.report.lines.push({ level: "warn", text: `${data.skipped.length} רשומות לא נקלטו: ${[...new Set(data.skipped)].slice(0, 3).join(", ")}.` });
      if (data.accounts.some((a) => a.rows.length && a.sign === "default" && a.remote.type === "bank")) c.report.lines.push({ level: "warn", text: "לא היה בנתונים סימן מובהק לכיוון הסכומים. בדוק שההכנסות מופיעות כחיוביות." });
      await audit(q, userId, "sync", `נוספו ${c.counts.added}, אומתו ${c.counts.merged}`); await bump(q, userId);
      return { added: c.counts.added, merged: c.counts.merged, flagged: c.counts.flagged, report: c.report };
    });
  } catch (e) {
    const msg = e instanceof SyncError ? e.message : "שגיאה פנימית בסנכרון";
    if (!(e instanceof SyncError)) console.error("sync failed", e instanceof Error ? e.name : "unknown");
    await db.asUser(userId, async (q) => { await q.query("UPDATE connections SET status = 'error', last_error = $3 WHERE user_id = $1 AND id = $2", [userId, connId, msg]); await audit(q, userId, "sync_failed", msg); await bump(q, userId); });
    throw e instanceof SyncError ? e : new Error(msg);
  }
}
