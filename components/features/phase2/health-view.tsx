"use client";

import { Alert, PageHead, Phase2Note, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { Metric } from "@/components/ui/metric";
import { Stat } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextField, type Errors } from "@/components/modal/form";
import { isValidDate, parseAmount } from "@/lib/domain";

export function HealthView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const h = data.health;
  const w = h.weight;
  const mn = Math.min(...w.map((x) => x[1])) - 0.3, mx = Math.max(...w.map((x) => x[1])) + 0.3;
  const pts = w.map((x, i): [number, number] => [20 + i * (260 / Math.max(1, w.length - 1)), 70 - ((x[1] - mn) / (mx - mn)) * 60]);
  const water = h.water.toFixed(2).replace(".", ",");

  function logDialog() {
    dlg.open({
      title: "Catat kesehatan", submit: "Simpan", initial: { k: "weight", val: "", date: today },
      render: () => (
        <>
          <SelectField name="k" label="Jenis catatan" options={[["weight", "Berat badan (kg)"], ["sleep", "Tidur (jam)"], ["ex", "Olahraga (menit)"]]} />
          <div className="row2">
            <TextField name="val" label="Nilai" req num />
            <TextField name="date" label="Tanggal" type="date" req />
          </div>
          <p className="hint">Satuan dan tanggal disimpan bersama setiap pengukuran.</p>
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const n = parseAmount(d.val);
        if (isNaN(n) || n <= 0) e.val = "Nilai harus angka lebih dari 0.";
        if (!isValidDate(String(d.date))) e.date = "Tanggal tidak valid.";
        if (Object.keys(e).length) return e;
        const date = String(d.date);
        await repos.health.update((x) => {
          if (d.k === "weight") x.weight.push([date, n]);
          else if (d.k === "sleep") { x.sleep.shift(); x.sleep.push(n); }
          else x.exercise.unshift([date, "Olahraga", n, "menit"]);
          return x;
        });
        await refresh();
        toast("Catatan kesehatan tersimpan");
      },
    });
  }

  return (
    <>
      <PageHead sub="Catatan tubuh, tidur, olahraga, dan hidrasi.">
        <button type="button" className="btn pri keep" onClick={logDialog}><Icon name="plus" size={15} /><span className="lb">Catat</span></button>
      </PageHead>
      <Phase2Note>Modul Health dijadwalkan setelah MVP stabil.</Phase2Note>
      <Alert kind="inf" icon="info">LIFLOO hanya menampilkan tren dan catatan Anda. Ini <b>bukan diagnosis atau saran medis</b>.</Alert>
      <div className="stats sec">
        <Stat label="Berat badan terakhir" value={`${w[w.length - 1][1].toFixed(1)} kg`} />
        <Stat label="Tidur rata-rata 7 hari" value={`${(h.sleep.reduce((a, x) => a + x, 0) / h.sleep.length).toFixed(1)} jam`} />
        <Stat label="Olahraga pekan ini" value={`${h.exercise.length} sesi`} />
        <Stat label="Minum hari ini" value={`${water} / 2,5 L`} />
      </div>
      <div className="cols">
        <Widget title="Tren berat badan" sub="6 pengukuran terakhir (kg)">
          <svg viewBox="0 0 300 90" width="100%" role="img" aria-label={`Berat badan turun dari ${w[0][1]} ke ${w[w.length - 1][1]} kg`}>
            <polyline fill="none" stroke="#c7a7ef" strokeWidth="2.5" points={pts.map((p) => p.join(",")).join(" ")} />
            {pts.map((p, i) => (
              <g key={i}>
                <circle cx={p[0]} cy={p[1]} r="4" fill="#1b1723" stroke="#c7a7ef" strokeWidth="2" />
                <text x={p[0]} y={p[1] - 8} fill="#aaa1b5" fontSize="9" textAnchor="middle">{w[i][1]}</text>
              </g>
            ))}
          </svg>
        </Widget>
        <Widget title="Tidur 7 hari" sub="Jam per malam">
          <div className="kbar">
            {h.sleep.map((v, i) => (
              <div key={i}><div className="p"><i className="k-ex" style={{ height: `${(v / 9) * 100}%`, width: "70%", maxWidth: 30 }} /></div><span>{v}</span></div>
            ))}
          </div>
        </Widget>
        <Widget title="Hidrasi hari ini" sub="Target 2,5 liter">
          <Metric label="Air minum" value={`${water} L`} pct={(h.water / 2.5) * 100} />
          <button type="button" className="btn" style={{ marginTop: 12, alignSelf: "flex-start" }}
            onClick={async () => { await repos.health.update((x) => ({ ...x, water: Math.min(4, +(x.water + 0.25).toFixed(2)) })); await refresh(); }}>
            <Icon name="drop" size={15} /> +250 ml
          </button>
        </Widget>
        <Widget title="Olahraga terbaru" sub="Dengan tanggal dan satuan">
          <div className="list">
            {h.exercise.map((e, i) => (
              <div className="li" key={i}><Icon name="flame" size={16} /><div className="grow"><div className="t">{e[1]}</div><div className="s">{fmt(e[0])}</div></div><b>{e[2]} {e[3]}</b></div>
            ))}
          </div>
        </Widget>
      </div>
    </>
  );
}
