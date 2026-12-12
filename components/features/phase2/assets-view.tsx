"use client";

import { Badge } from "@/components/ui/badge";
import { Empty, PageHead, Phase2Note, Stat } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { TextField, type Errors } from "@/components/modal/form";
import { isValidDate, parseAmount, rp, type Asset } from "@/lib/domain";
import { newUuid } from "@/lib/uuid";

export function AssetsView() {
  const { data, repos, refresh, today, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const tot = data.assets.reduce((a, x) => a + x.estimatedValue, 0);

  function assetDialog(id?: string) {
    const a0 = id ? data.assets.find((x) => x.id === id) : undefined;
    const opId = newUuid(); // idempotensi per pembukaan form
    dlg.open({
      title: a0 ? "Edit asset" : "New asset", submit: "Save",
      initial: a0
        ? { n: a0.name, buy: a0.boughtOn, price: String(a0.price), warr: a0.warrantyUntil, val: String(a0.estimatedValue), svc: a0.nextServiceDate, svt: a0.nextServiceTitle }
        : { n: "", buy: today, price: "", warr: "", val: "", svc: "", svt: "" },
      render: () => (
        <>
          <TextField name="n" label="Asset name" req />
          <div className="row2">
            <TextField name="buy" label="Purchase date" type="date" req />
            <TextField name="price" label="Purchase price (Rp)" req num />
          </div>
          <div className="row2">
            <TextField name="warr" label="Warranty until (optional)" type="date" />
            <TextField name="val" label="Estimated value (Rp, optional)" num />
          </div>
          <div className="row2">
            <TextField name="svc" label="Next service date (optional)" type="date" />
            <TextField name="svt" label="Service description (optional)" placeholder="e.g. Oil change" />
          </div>
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Asset name is required.";
        if (!isValidDate(String(d.buy))) e.buy = "Invalid date.";
        const p = parseAmount(d.price);
        if (isNaN(p) || p < 0) e.price = "Price must be a number.";
        const v = d.val ? parseAmount(d.val) : p;
        if (isNaN(v) || v < 0) e.val = "Estimated value must be a number.";
        if (d.warr && !isValidDate(String(d.warr))) e.warr = "Invalid date.";
        if (d.svc && !isValidDate(String(d.svc))) e.svc = "Invalid date.";
        if (Object.keys(e).length) return e;
        const rec = {
          name: String(d.n).trim(), boughtOn: String(d.buy), price: Math.round(p), warrantyUntil: String(d.warr || ""),
          nextServiceDate: String(d.svc || ""), nextServiceTitle: String(d.svt || "").trim(), estimatedValue: Math.round(v),
        };
        if (a0) await repos.assets.update(a0.id, rec);
        else await repos.assets.create({ ...rec, opId });
        await refresh();
        toast("Asset saved");
      },
    });
  }

  const card = (a: Asset) => {
    const w = !!a.warrantyUntil && a.warrantyUntil >= today;
    const od = !!a.nextServiceDate && a.nextServiceDate < today;
    return (
      <section className="w" key={a.id} aria-label={a.name}>
        <div className="wh">
          <div><h2>{a.name}</h2><p>Bought {fmt(a.boughtOn)} · {rp(a.price)}</p></div>
          {w ? <Badge kind="ok" icon="shield">Under warranty</Badge> : a.warrantyUntil ? <Badge kind="mu" icon="shield">Warranty expired</Badge> : <Badge kind="mu" icon="shield">No warranty</Badge>}
        </div>
        <div className="stats" style={{ marginBottom: 10 }}>
          <Stat label="Estimated value" value={rp(a.estimatedValue)} />
          <Stat label="Warranty until" value={fmt(a.warrantyUntil)} valueStyle={{ fontSize: 15 }} />
        </div>
        <div className="card" style={{ fontSize: 13 }}>
          <Icon name="clock" size={14} /> Next service: <b>{a.nextServiceDate ? (a.nextServiceTitle || "Service") : "Not scheduled"}</b><br />
          {od ? <Badge kind="er" icon="alert">Overdue since {fmt(a.nextServiceDate)}</Badge> : <span className="sub">{a.nextServiceDate ? fmt(a.nextServiceDate) : "Edit the asset to set a date."}</span>}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button type="button" className="btn sm" onClick={() => assetDialog(a.id)}><Icon name="edit" size={14} /> Edit</button>
          <button type="button" className="btn sm dng" aria-label={`Archive asset ${a.name}`}
            onClick={() => dlg.confirm("Archive asset?", <><b>{a.name}</b> will be removed from this list. Its record is kept, not deleted.</>, "Archive", async () => {
              await repos.assets.remove(a.id); await refresh(); toast("Asset archived", "arch");
            })}><Icon name="arch" size={14} /> Archive</button>
        </div>
      </section>
    );
  };

  return (
    <>
      <PageHead sub="Personal belongings, warranties, and maintenance schedule.">
        <button type="button" className="btn pri keep" onClick={() => assetDialog()}><Icon name="plus" size={15} /><span className="lb">New asset</span></button>
      </PageHead>
      <Phase2Note>Estimated values are entered manually by you.</Phase2Note>
      <div className="stats sec"><Stat label="Number of assets" value={data.assets.length} /><Stat label="Total estimated value" value={rp(tot)} /></div>
      {!data.assets.length && (
        <Empty>
          <p style={{ marginBottom: 10 }}>No assets yet. Add something you own to track its warranty and next service.</p>
          <button type="button" className="btn pri" onClick={() => assetDialog()}><Icon name="plus" size={15} /> Add your first asset</button>
        </Empty>
      )}
      <div className="g">{data.assets.map(card)}</div>
    </>
  );
}
