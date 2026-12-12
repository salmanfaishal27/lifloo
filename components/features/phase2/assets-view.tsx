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
      title: "New asset", submit: "Save", initial: { n: "", buy: today, price: "", warr: "" },
      render: () => (
        <>
          <TextField name="n" label="Asset name" req />
          <div className="row2">
            <TextField name="buy" label="Purchase date" type="date" req />
            <TextField name="price" label="Purchase price (Rp)" req num />
          </div>
          <TextField name="warr" label="Warranty until (optional)" type="date" />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Asset name is required.";
        if (!isValidDate(String(d.buy))) e.buy = "Invalid date.";
        const p = parseAmount(d.price);
        if (isNaN(p) || p < 0) e.price = "Price must be a number.";
        if (Object.keys(e).length) return e;
        await repos.assets.create({
          name: String(d.n).trim(), boughtOn: String(d.buy), price: Math.round(p), warrantyUntil: String(d.warr || d.buy),
          nextServiceDate: addDays(today, 180), nextServiceTitle: "Not scheduled yet", estimatedValue: Math.round(p),
        });
        await refresh();
        toast("Asset saved");
      },
    });
  }

  return (
    <>
      <PageHead sub="Personal belongings, warranties, and maintenance schedule.">
        <button type="button" className="btn pri keep" onClick={newAsset}><Icon name="plus" size={15} /><span className="lb">New asset</span></button>
      </PageHead>
      <Phase2Note>Estimated values are entered manually by you.</Phase2Note>
      <div className="stats sec"><Stat label="Number of assets" value={data.assets.length} /><Stat label="Total estimated value" value={rp(tot)} /></div>
      <div className="g">
        {data.assets.map((a) => {
          const w = a.warrantyUntil >= today, od = a.nextServiceDate < today;
          return (
            <section className="w" key={a.id} aria-label={a.name}>
              <div className="wh">
                <div><h2>{a.name}</h2><p>Bought {fmt(a.boughtOn)} · {rp(a.price)}</p></div>
                {w ? <Badge kind="ok" icon="shield">Under warranty</Badge> : <Badge kind="mu" icon="shield">Warranty expired</Badge>}
              </div>
              <div className="stats" style={{ marginBottom: 10 }}>
                <Stat label="Estimated value" value={rp(a.estimatedValue)} />
                <Stat label="Warranty until" value={fmt(a.warrantyUntil)} valueStyle={{ fontSize: 15 }} />
              </div>
              <div className="card" style={{ fontSize: 13 }}>
                <Icon name="clock" size={14} /> Next service: <b>{a.nextServiceTitle}</b><br />
                {od ? <Badge kind="er" icon="alert">Overdue since {fmt(a.nextServiceDate)}</Badge> : <span className="sub">{fmt(a.nextServiceDate)}</span>}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
