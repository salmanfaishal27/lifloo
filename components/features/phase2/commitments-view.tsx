"use client";

import { BillStatusBadge, Badge } from "@/components/ui/badge";
import { PageHead, Phase2Note, Stat } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextField, type Errors } from "@/components/modal/form";
import { addDays, billStatus, isValidDate, parseAmount, rp, type Bill } from "@/lib/domain";

export function CommitmentsView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const bs = [...data.bills].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const un = data.bills.filter((b) => !b.paid);
  const sub = data.bills.filter((b) => b.subscription && b.frequency === "Bulanan").reduce((a, b) => a + b.amount, 0);

  function newBill() {
    dlg.open({
      title: "Tagihan baru", submit: "Simpan", initial: { n: "", amt: "", due: addDays(today, 7), freq: "Bulanan" },
      render: () => (
        <>
          <TextField name="n" label="Nama tagihan / langganan" req />
          <div className="row2">
            <TextField name="amt" label="Nominal (Rp)" req num />
            <TextField name="due" label="Jatuh tempo" type="date" req />
          </div>
          <SelectField name="freq" label="Frekuensi" options={["Sekali", "Bulanan", "3 bulanan", "Tahunan"]} />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Nama wajib diisi.";
        const a = parseAmount(d.amt);
        if (isNaN(a) || a <= 0) e.amt = "Nominal harus lebih dari 0.";
        if (!isValidDate(String(d.due))) e.due = "Tanggal tidak valid.";
        if (Object.keys(e).length) return e;
        await repos.bills.create({ name: String(d.n).trim(), amount: Math.round(a), dueDate: String(d.due), frequency: d.freq as Bill["frequency"], paid: false });
        await refresh();
        toast("Tagihan tersimpan");
      },
    });
  }

  async function togglePaid(b: Bill) {
    await repos.bills.update(b.id, { paid: !b.paid, paidOn: b.paid ? undefined : today });
    await refresh();
    toast(!b.paid ? `Ditandai dibayar: ${b.name}` : "Pembayaran dibatalkan");
  }

  return (
    <>
      <PageHead sub="Tagihan dan langganan dengan jatuh tempo dan status pembayaran.">
        <button type="button" className="btn pri keep" onClick={newBill}><Icon name="plus" size={15} /><span className="lb">Tagihan baru</span></button>
      </PageHead>
      <Phase2Note>Tagihan yang belum dibayar tampil juga di Overview.</Phase2Note>
      <div className="stats sec">
        <Stat label="Belum dibayar" value={rp(un.reduce((a, b) => a + b.amount, 0))} />
        <Stat label="Terlambat" value={`${data.bills.filter((b) => billStatus(b, today) === "Terlambat").length} tagihan`} />
        <Stat label="Langganan bulanan" value={rp(sub)} />
      </div>
      <section className="w" aria-label="Daftar tagihan">
        <div className="list">
          {bs.map((b) => (
            <div className="li" key={b.id} style={{ flexWrap: "wrap" }}>
              <span style={{ width: 34, height: 34, borderRadius: 11, background: "#251d31", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ac2)", flex: "none" }}><Icon name="receipt" size={17} /></span>
              <div className="grow" style={{ minWidth: 160 }}>
                <div className="t">{b.name}{b.subscription && <> <Badge kind="mu">Langganan</Badge></>}</div>
                <div className="s">Jatuh tempo {fmt(b.dueDate)} · {b.frequency}{b.paid ? ` · dibayar ${fmt(b.paidOn)}` : ""}</div>
              </div>
              <b>{rp(b.amount)}</b>
              <BillStatusBadge value={billStatus(b, today)} />
              <button type="button" className="btn sm" onClick={() => togglePaid(b)}>{b.paid ? "Batalkan bayar" : "Tandai dibayar"}</button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
