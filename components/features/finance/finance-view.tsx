"use client";

import { useState } from "react";
import { Alert, Empty, PageHead, Stat, Tabs, Widget } from "@/components/ui/blocks";
import { Badge, BudgetBadge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { Metric, ProgressBar } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import {
  accountBalance, budgetPercent, budgetStatus, formatNumber, goalProgress, monthOf, rp,
  spentInCategory, sumByKind, totalBalance, type Transaction,
} from "@/lib/domain";
import { useFinanceDialogs } from "./dialogs";

type FTab = "ringkasan" | "akun" | "transaksi" | "anggaran" | "kategori";
const MONTH = "2026-12";
const range = (m: string) => [`${m}-01`, `${m}-31`] as const;

function TxRow({ t }: { t: Transaction }) {
  const { fmt } = useApp();
  const { txDialog, accName } = useFinanceDialogs();
  const dlg = useDialog();
  const toast = useToast();
  const { repos, refresh } = useApp();
  const tr = t.kind === "transfer";
  const sign = t.kind === "income" ? "+" : t.kind === "expense" ? "−" : "⇄";
  return (
    <div className="li">
      <span style={{ width: 34, height: 34, borderRadius: 11, background: "#251d31", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ac2)", flex: "none" }}>
        <Icon name={tr ? "swap" : t.kind === "income" ? "trend" : "wallet"} size={17} />
      </span>
      <div className="grow">
        <div className="t">{t.note || "(tanpa catatan)"}</div>
        <div className="s">{fmt(t.date)} · {tr ? `${accName(t.accountId)} → ${accName(t.toAccountId)}` : `${accName(t.accountId)} · ${t.category}${t.subcategory ? ` › ${t.subcategory}` : ""}`}</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <b style={{ fontSize: 14 }}>{sign} {formatNumber(t.amount)}</b>
        <div className="s">{tr ? "Transfer · bukan pemasukan/pengeluaran" : t.kind === "income" ? "Pemasukan" : "Pengeluaran"}</div>
      </div>
      <button type="button" className="ibtn" onClick={() => txDialog(t.id)} aria-label={`Ubah transaksi ${t.note}`}><Icon name="edit" size={16} /></button>
      <button type="button" className="ibtn" aria-label={`Hapus transaksi ${t.note}`}
        onClick={() => dlg.confirm("Hapus transaksi?", <><b>{t.note || "Transaksi"}</b> ({rp(t.amount)}, {fmt(t.date)}) akan dihapus dan saldo akun dihitung ulang. Tindakan ini tidak dapat dibatalkan.</>, "Hapus", async () => {
          await repos.transactions.remove(t.id); await refresh(); toast("Transaksi dihapus", "trash");
        })}><Icon name="trash" size={16} /></button>
    </div>
  );
}

function WeekBars({ month }: { month: string }) {
  const { data } = useApp();
  const w = [[1, 7], [8, 14], [15, 21], [22, 31]];
  const rows = w.map(([a, b]) => {
    const r = [`${month}-${String(a).padStart(2, "0")}`, `${month}-${String(b).padStart(2, "0")}`] as const;
    return { l: `${a}–${b}`, i: sumByKind(data.transactions, "income", r), e: sumByKind(data.transactions, "expense", r) };
  });
  const mx = Math.max(1, ...rows.flatMap((x) => [x.i, x.e]));
  return (
    <>
      <div className="kbar" role="img" aria-label={`Arus kas per minggu: ${rows.map((x) => `minggu ${x.l}: masuk ${rp(x.i)}, keluar ${rp(x.e)}`).join("; ")}`}>
        {rows.map((x) => (
          <div key={x.l}>
            <div className="p"><i className="k-in" style={{ height: `${Math.max(3, (x.i / mx) * 100)}%` }} /><i className="k-ex" style={{ height: `${Math.max(3, (x.e / mx) * 100)}%` }} /></div>
            <span>{x.l}</span>
          </div>
        ))}
      </div>
      <div className="chips" style={{ marginTop: 10 }}>
        <span className="chip"><i className="k-in" style={{ width: 10, height: 10, borderRadius: 3 }} />Pemasukan</span>
        <span className="chip"><i className="k-ex" style={{ width: 10, height: 10, borderRadius: 3 }} />Pengeluaran</span>
      </div>
    </>
  );
}

export function FinanceView() {
  const { data, repos, refresh } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const d = useFinanceDialogs();
  const [tab, setTab] = useState<FTab>("ringkasan");
  const [showArch, setShowArch] = useState(false);
  const [f, setF] = useState({ p: "2026-12", a: "", t: "", c: "", q: "" });

  const head = (
    <>
      <PageHead sub="Akun, transaksi, anggaran, dan kategori. Saldo dihitung dari saldo awal + transaksi.">
        <button type="button" className="btn" onClick={d.transferDialog}><Icon name="swap" size={15} /><span className="lb">Transfer</span></button>
        <button type="button" className="btn pri keep" onClick={() => d.txDialog()}><Icon name="plus" size={15} /><span className="lb">Transaksi</span></button>
      </PageHead>
      <Tabs<FTab> value={tab} onChange={setTab} tabs={[
        { key: "ringkasan", label: "Ringkasan" }, { key: "akun", label: "Akun" }, { key: "transaksi", label: "Transaksi" },
        { key: "anggaran", label: "Anggaran" }, { key: "kategori", label: "Kategori" },
      ]} />
    </>
  );

  if (tab === "ringkasan") {
    const r = range(MONTH);
    const inc = sumByKind(data.transactions, "income", r), ex = sumByKind(data.transactions, "expense", r);
    const total = totalBalance(data.accounts, data.transactions);
    const g1 = data.goals.find((g) => g.id === "g1")!;
    const acc = data.accounts.find((a) => a.id === g1.linkedAccountId);
    const p = goalProgress(g1, acc ? accountBalance(acc, data.transactions) : 0);
    return (
      <>
        {head}
        <div className="stats sec">
          <Stat label="Saldo total" value={rp(total)} />
          <Stat label="Pemasukan Des 2026" value={rp(inc)} />
          <Stat label="Pengeluaran Des 2026" value={rp(ex)} />
          <Stat label="Arus kas bersih" value={`${inc - ex >= 0 ? "+ " : ""}${rp(inc - ex)}`} />
        </div>
        <div className="cols">
          <Widget title="Arus kas per minggu" sub="Periode 1–31 Des 2026. Transfer antar-akun tidak dihitung."><WeekBars month={MONTH} /></Widget>
          <Widget title="Tabungan & utang" sub="Target dana dan cicilan (Should)">
            <Metric label={`Dana darurat: ${p.label}`} value={`${p.pct}%`} pct={p.pct} />
            <div className="card" style={{ marginTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>Cicilan ponsel</b><Badge kind="wn" icon="clock">5 cicilan tersisa</Badge></div>
              <div className="sub" style={{ marginTop: 4 }}>Sisa {rp(3625000)} · jatuh tempo tiap tanggal 10 · Rp 725.000/bulan</div>
            </div>
          </Widget>
        </div>
      </>
    );
  }

  if (tab === "akun") {
    const list = data.accounts.filter((a) => showArch || !a.archived);
    return (
      <>
        {head}
        <div className="fbar" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <label className="chk"><input type="checkbox" checked={showArch} onChange={(e) => setShowArch(e.target.checked)} /> Tampilkan akun terarsip</label>
          <button type="button" className="btn" onClick={() => d.accountDialog()}><Icon name="plus" size={15} /> Tambah akun</button>
        </div>
        <div className="g">
          {list.map((a) => (
            <section className="w" key={a.id} style={a.archived ? { opacity: 0.8 } : undefined} aria-label={a.name}>
              <div className="wh"><div><h2>{a.name}</h2><p>{a.type}{a.archived ? " · Terarsip" : ""}</p></div>{a.archived && <Badge kind="mu" icon="arch">Terarsip</Badge>}</div>
              <Stat label="Saldo saat ini" value={rp(accountBalance(a, data.transactions))} />
              <p className="sub" style={{ margin: "8px 0" }}>Saldo awal {rp(a.openingBalance)} + transaksi terkait</p>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn sm" onClick={() => d.accountDialog(a.id)}><Icon name="edit" size={14} /> Ubah</button>
                <button type="button" className="btn sm" onClick={() => {
                  if (a.archived) { repos.accounts.update(a.id, { archived: false }).then(refresh); toast("Akun diaktifkan lagi"); return; }
                  dlg.confirm("Arsipkan akun?", <><b>{a.name}</b> (saldo {rp(accountBalance(a, data.transactions))}) disembunyikan dari daftar aktif dan total saldo. Riwayat transaksi tetap tersimpan.</>, "Arsipkan", async () => {
                    await repos.accounts.update(a.id, { archived: true }); await refresh(); toast("Akun diarsipkan", "arch");
                  });
                }}><Icon name="arch" size={14} /> {a.archived ? "Aktifkan lagi" : "Arsipkan"}</button>
              </div>
            </section>
          ))}
        </div>
      </>
    );
  }

  if (tab === "transaksi") {
    const l = data.transactions
      .filter((t) => (f.p === "semua" || monthOf(t.date) === f.p) && (!f.a || t.accountId === f.a || t.toAccountId === f.a) && (!f.t || t.kind === f.t) && (!f.c || t.category === f.c)
        && (!f.q || (t.note + t.category + t.subcategory).toLowerCase().includes(f.q.toLowerCase())))
      .sort((a, b) => b.date.localeCompare(a.date));
    const i = l.filter((t) => t.kind === "income").reduce((a, t) => a + t.amount, 0);
    const e = l.filter((t) => t.kind === "expense").reduce((a, t) => a + t.amount, 0);
    return (
      <>
        {head}
        <div className="fbar">
          <div className="fld" style={{ margin: 0, flex: "1 1 150px" }}>
            <label htmlFor="fp" className="sr">Periode</label>
            <select id="fp" className="in" value={f.p} onChange={(ev) => setF({ ...f, p: ev.target.value })}>
              <option value="2026-12">Des 2026</option><option value="2026-11">Nov 2026</option><option value="semua">Semua periode</option>
            </select>
          </div>
          <select className="in" aria-label="Akun" value={f.a} onChange={(ev) => setF({ ...f, a: ev.target.value })}>
            <option value="">Semua akun</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select className="in" aria-label="Jenis" value={f.t} onChange={(ev) => setF({ ...f, t: ev.target.value })}>
            <option value="">Semua jenis</option><option value="income">Pemasukan</option><option value="expense">Pengeluaran</option><option value="transfer">Transfer</option>
          </select>
          <select className="in" aria-label="Kategori" value={f.c} onChange={(ev) => setF({ ...f, c: ev.target.value })}>
            <option value="">Semua kategori</option>{data.categories.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
          <input className="in" type="search" value={f.q} placeholder="Cari catatan…" aria-label="Cari transaksi" onChange={(ev) => setF({ ...f, q: ev.target.value })} />
        </div>
        <div className="stats" style={{ marginBottom: 12 }}>
          <Stat label="Hasil filter" value={`${l.length} transaksi`} /><Stat label="Pemasukan" value={rp(i)} /><Stat label="Pengeluaran" value={rp(e)} />
        </div>
        <section className="w" aria-label="Daftar transaksi">
          <div className="list">
            {l.map((t) => <TxRow key={t.id} t={t} />)}
            {!l.length && <Empty>Tidak ada transaksi yang cocok dengan filter. <button type="button" className="btn sm" onClick={() => setF({ p: "2026-12", a: "", t: "", c: "", q: "" })}>Reset filter</button></Empty>}
          </div>
        </section>
      </>
    );
  }

  if (tab === "anggaran") {
    const buds = data.budgets.filter((b) => b.month === MONTH);
    const bt = buds.reduce((a, b) => a + b.amount, 0);
    const bs = buds.reduce((a, b) => a + spentInCategory(data.transactions, b.category, MONTH), 0);
    const free = data.categories.filter((c) => c.kind === "expense" && !buds.some((b) => b.category === c.name));
    return (
      <>
        {head}
        <Alert kind="inf" icon="info">Anggaran periode <b>Desember 2026</b>. Status memakai teks dan ikon: Aman (&lt; 80%), Hampir habis (80–100%), Melebihi (&gt; 100%).</Alert>
        <div className="stats sec"><Stat label="Total anggaran" value={rp(bt)} /><Stat label="Realisasi" value={rp(bs)} /><Stat label="Sisa" value={rp(bt - bs)} /></div>
        <section className="w" aria-label="Anggaran per kategori">
          <div className="list">
            {buds.map((b) => {
              const sp = spentInCategory(data.transactions, b.category, MONTH);
              const p = budgetPercent(sp, b.amount), st = budgetStatus(p);
              return (
                <div className="li" key={b.category} style={{ flexDirection: "column", alignItems: "stretch", gap: 6, padding: "12px 6px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <b>{b.category}</b>
                    <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <BudgetBadge status={st} />
                      <button type="button" className="ibtn" onClick={() => d.budgetDialog(b.category)} aria-label={`Ubah anggaran ${b.category}`}><Icon name="edit" size={16} /></button>
                    </span>
                  </div>
                  <ProgressBar label={`Realisasi ${b.category}`} pct={p} kind={st.level === "melebihi" ? "er" : st.level === "hampir" ? "wn" : ""} />
                  <div className="s">{rp(sp)} dari {rp(b.amount)} ({Math.round(p)}%) · {b.amount - sp >= 0 ? `sisa ${rp(b.amount - sp)}` : `lebih ${rp(sp - b.amount)}`}</div>
                </div>
              );
            })}
          </div>
          {free.length > 0 && <button type="button" className="btn dash" style={{ marginTop: 8 }} onClick={() => d.budgetDialog()}><Icon name="plus" size={15} /> Tetapkan anggaran kategori lain ({free.length})</button>}
        </section>
      </>
    );
  }

  return (
    <>
      {head}
      <div className="fbar" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={() => d.categoryDialog(true)}><Icon name="plus" size={15} /> Subkategori</button>
        <button type="button" className="btn pri" onClick={() => d.categoryDialog()}><Icon name="plus" size={15} /> Kategori</button>
      </div>
      <div className="cols">
        {(["expense", "income"] as const).map((k) => {
          const cs = data.categories.filter((c) => c.kind === k);
          return (
            <Widget key={k} title={k === "expense" ? "Kategori pengeluaran" : "Kategori pemasukan"} sub={`${cs.length} kategori`}>
              <div className="list">
                {cs.map((c) => (
                  <div className="li" key={c.name} style={{ alignItems: "flex-start" }}>
                    <div className="grow">
                      <b>{c.name}</b>
                      <div className="chips" style={{ marginTop: 5 }}>
                        {c.subcategories.map((s) => <span className="chip" key={s}>{s}</span>) }
                        {!c.subcategories.length && <span className="sub">Tanpa subkategori</span>}
                      </div>
                    </div>
                    <button type="button" className="ibtn" aria-label={`Hapus kategori ${c.name}`} onClick={() => {
                      const n = data.transactions.filter((x) => x.category === c.name).length;
                      const hasBud = data.budgets.some((b) => b.category === c.name);
                      if (n || hasBud) { toast(`"${c.name}" tidak dapat dihapus: dipakai ${n} transaksi${hasBud ? " dan satu anggaran" : ""}.`, "alert"); return; }
                      dlg.confirm("Hapus kategori?", <>Kategori <b>{c.name}</b> belum dipakai dan akan dihapus.</>, "Hapus", async () => { await repos.categories.remove(c.name); await refresh(); });
                    }}><Icon name="trash" size={16} /></button>
                  </div>
                ))}
              </div>
            </Widget>
          );
        })}
      </div>
    </>
  );
}
