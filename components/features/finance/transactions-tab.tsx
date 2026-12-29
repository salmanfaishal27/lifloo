"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Empty, Stat } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";
import { addDays, loanTotals, monthLabel, monthOf, prevMonth, rp, sumByKind, type Transaction } from "@/lib/domain";
import { userMessage } from "@/lib/repositories/errors";
import { LoanNote } from "./loan-note";
import { TxRow } from "./tx-row";

export interface TxFilters { p: string; a: string; t: string; c: string; q: string }
const PAGE = 100;

/** Bulan `YYYY-MM` n bulan sebelum `m`. */
const monthsBack = (m: string, n: number): string => { let x = m; for (let i = 0; i < n; i++) x = prevMonth(x); return x; };
/** Hari terakhir bulan `YYYY-MM`. */
function monthEnd(m: string): string { let d = `${m}-01`; while (addDays(d, 1).startsWith(m)) d = addDays(d, 1); return d; }

/**
 * Tab Transactions. Snapshot hanya memuat transaksi sejak `history.windowStart`; bila filter menjangkau sebelum itu
 * ("All periods" atau bulan lama), daftar dimuat dari GET /api/v1/transactions secara berhalaman (Load more),
 * dengan keadaan memuat / kosong / gagal yang jelas. Total yang tampil hanya mencakup data yang SUDAH dimuat.
 */
export function TransactionsTab({ f, setF, head }: { f: TxFilters; setF: Dispatch<SetStateAction<TxFilters>>; head: ReactNode }) {
  const { data, repos, month: MONTH } = useApp();
  const h = data.history;
  const ws = h?.windowStart;
  const truncated = !!h?.truncated;

  // Periode: bulan ini, bulan lalu, bulan-bulan lama, atau semua.
  const olderMonths = useMemo(() => Array.from({ length: 24 }, (_, i) => monthsBack(MONTH, i + 2)), [MONTH]);
  const needsApi = truncated && !!ws && (f.p === "semua" || `${f.p}-01` < ws);

  const [rows, setRows] = useState<Transaction[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "more" | "error">("idle");
  const [err, setErr] = useState("");
  const token = useRef(0);

  const query = useMemo(() => ({
    from: f.p === "semua" ? undefined : `${f.p}-01`, to: f.p === "semua" ? undefined : monthEnd(f.p),
    accountId: f.a || undefined, kind: (f.t || undefined) as Transaction["kind"] | undefined, category: f.c || undefined,
  }), [f.p, f.a, f.t, f.c]);

  const load = useCallback(async (after: string | null) => {
    const my = ++token.current;
    setState(after ? "more" : "loading"); setErr("");
    try {
      const page = await repos.transactions.page({ ...query, limit: PAGE, cursor: after ?? undefined });
      if (my !== token.current) return; // filter berubah selagi memuat
      setRows((cur) => {
        if (!after) return page.items;
        const seen = new Set(cur.map((t) => t.id));
        return [...cur, ...page.items.filter((t) => !seen.has(t.id))];
      });
      setCursor(page.nextCursor);
      setState("idle");
    } catch (e) {
      if (my !== token.current) return;
      setErr(userMessage(e)); setState("error");
    }
  }, [repos, query]);

  // Muat ulang dari awal saat filter berubah atau data snapshot berubah (mis. setelah edit/hapus).
  useEffect(() => {
    if (!needsApi) { token.current++; setRows([]); setCursor(null); setState("idle"); return; }
    setRows([]); setCursor(null);
    void load(null);
  }, [needsApi, load, data]);

  const src = needsApi ? rows : data.transactions;
  const l = useMemo(() => src
    .filter((t) => (needsApi || f.p === "semua" || monthOf(t.date) === f.p) && (!f.a || t.accountId === f.a || t.toAccountId === f.a) && (!f.t || t.kind === f.t) && (!f.c || t.category === f.c)
      && (!f.q || (t.note + t.category + t.subcategory).toLowerCase().includes(f.q.toLowerCase())))
    .sort((a, b) => b.date.localeCompare(a.date)), [src, needsApi, f]);
  const i = sumByKind(l, "income");
  const e = sumByKind(l, "expense");
  const partial = needsApi && cursor !== null;
  const loadedOnly = needsApi ? (partial ? "Loaded so far" : "Filtered results") : "Filtered results";

  return (
    <>
      {head}
      <div className="fbar">
        <div className="fld" style={{ margin: 0, flex: "1 1 150px" }}>
          <label htmlFor="fp" className="sr">Period</label>
          <select id="fp" className="in" value={f.p} onChange={(ev) => setF({ ...f, p: ev.target.value })}>
            <option value={MONTH}>{monthLabel(MONTH)}</option><option value={prevMonth(MONTH)}>{monthLabel(prevMonth(MONTH))}</option>
            {truncated && <optgroup label="Older months">{olderMonths.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</optgroup>}
            <option value="semua">All periods</option>
          </select>
        </div>
        <select className="in" aria-label="Account" value={f.a} onChange={(ev) => setF({ ...f, a: ev.target.value })}>
          <option value="">All accounts</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="in" aria-label="Type" value={f.t} onChange={(ev) => setF({ ...f, t: ev.target.value })}>
          <option value="">All types</option><option value="income">Income</option><option value="expense">Expense</option><option value="transfer">Transfer</option>
        </select>
        <select className="in" aria-label="Category" value={f.c} onChange={(ev) => setF({ ...f, c: ev.target.value })}>
          <option value="">All categories</option>{data.categories.map((c) => <option key={c.name}>{c.name}</option>)}
        </select>
        <input className="in" type="search" value={f.q} placeholder="Search notes…" aria-label="Search transactions" onChange={(ev) => setF({ ...f, q: ev.target.value })} />
      </div>
      {needsApi && (
        <p className="sub" role="status" style={{ margin: "0 0 10px" }}>
          Showing older history{ws ? ` (before ${ws} and later)` : ""} loaded in pages of {PAGE}.
          {partial ? " Totals and search cover only the transactions loaded so far; use Load more to continue." : ""}
        </p>
      )}
      <div className="stats" style={{ marginBottom: 12 }}>
        <Stat label={loadedOnly} value={state === "loading" ? "Loading…" : `${l.length} ${l.length === 1 ? "transaction" : "transactions"}${partial ? "+" : ""}`} /><Stat label="Income" value={rp(i)} /><Stat label="Expenses" value={rp(e)} />
      </div>
      <LoanNote x={loanTotals(l)} />
      <section className="w" aria-label="Transaction list" aria-busy={state === "loading" || state === "more"}>
        <div className="list">
          {l.map((t) => <TxRow key={t.id} t={t} />)}
          {state === "loading" && <Empty>Loading transactions…</Empty>}
          {state === "error" && (
            <Empty>Could not load the transaction history: {err} The list above may be incomplete.{" "}
              <button type="button" className="btn sm" onClick={() => void load(state === "error" && rows.length ? cursor : null)}>Try again</button></Empty>
          )}
          {state === "idle" && !l.length && (
            <Empty>{partial ? "No loaded transactions match yet. " : "No transactions match the filters. "}
              {partial && <button type="button" className="btn sm" onClick={() => void load(cursor)}>Load more</button>}{" "}
              <button type="button" className="btn sm" onClick={() => setF({ p: MONTH, a: "", t: "", c: "", q: "" })}>Reset filters</button></Empty>
          )}
        </div>
        {needsApi && cursor !== null && state !== "loading" && (
          <div style={{ textAlign: "center", marginTop: 10 }}>
            <button type="button" className="btn" disabled={state === "more"} onClick={() => void load(cursor)}>{state === "more" ? "Loading…" : "Load more"}</button>
          </div>
        )}
        {needsApi && state === "idle" && cursor === null && l.length > 0 && <p className="sub" style={{ textAlign: "center", marginTop: 10 }}>End of history.</p>}
      </section>
    </>
  );
}
