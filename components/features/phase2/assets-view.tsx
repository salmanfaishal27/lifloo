"use client";

import { Badge } from "@/components/ui/badge";
import { PageHead, Phase2Note, Stat } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { TextField, type Errors } from "@/components/modal/form";
import { addDays, isValidDate, parseAmount, rp } from "@/lib/domain";

export function AssetsView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const tot = data.assets.reduce((a, x) => a + x.estimatedValue, 0);

  function newAsset() {
    dlg.open({
      title: "Aset baru", submit: "Simpan", initial: { n: "", buy: today, price: "", warr: "" },
      render: () => (
        <>
          <TextField name="n" label="Nama aset" req />
          <div className="row2">
            <TextField name="buy" label="Tanggal beli" type="date" req />
            <TextField name="price" label="Harga beli (Rp)" req num />
          </div>
          <TextField name="warr" label="Garansi sampai (opsional)" type="date" />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Nama aset wajib diisi.";
        if (!isValidDate(String(d.buy))) e.buy = "Tanggal tidak valid.";
        const p = parseAmount(d.price);
        if (isNaN(p) || p < 0) e.price = "Harga harus angka.";
        if (Object.keys(e).length) return e;
        await repos.assets.create({
          name: String(d.n).trim(), boughtOn: String(d.buy), price: Math.round(p), warrantyUntil: String(d.warr || d.buy),
          nextServiceDate: addDays(today, 180), nextServiceTitle: "Belum dijadwalkan", estimatedValue: Math.round(p),
        });
        await refresh();
        toast("Aset tersimpan");
      },
    });
  }

  return (
    <>
      <PageHead sub="Barang pribadi, garansi, dan jadwal perawatan.">
        <button type="button" className="btn pri keep" onClick={newAsset}><Icon name="plus" size={15} /><span className="lb">Aset baru</span></button>
      </PageHead>
      <Phase2Note>Estimasi nilai diisi manual oleh Anda.</Phase2Note>
      <div className="stats sec"><Stat label="Jumlah aset" value={data.assets.length} /><Stat label="Estimasi nilai total" value={rp(tot)} /></div>
      <div className="g">
        {data.assets.map((a) => {
          const w = a.warrantyUntil >= today, od = a.nextServiceDate < today;
          return (
            <section className="w" key={a.id} aria-label={a.name}>
              <div className="wh">
                <div><h2>{a.name}</h2><p>Dibeli {fmt(a.boughtOn)} · {rp(a.price)}</p></div>
                {w ? <Badge kind="ok" icon="shield">Garansi aktif</Badge> : <Badge kind="mu" icon="shield">Garansi habis</Badge>}
              </div>
              <div className="stats" style={{ marginBottom: 10 }}>
                <Stat label="Estimasi nilai" value={rp(a.estimatedValue)} />
                <Stat label="Garansi s/d" value={fmt(a.warrantyUntil)} valueStyle={{ fontSize: 15 }} />
              </div>
              <div className="card" style={{ fontSize: 13 }}>
                <Icon name="clock" size={14} /> Perawatan berikutnya: <b>{a.nextServiceTitle}</b><br />
                {od ? <Badge kind="er" icon="alert">Lewat tenggat {fmt(a.nextServiceDate)}</Badge> : <span className="sub">{fmt(a.nextServiceDate)}</span>}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
