"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Check, Empty, PageHead } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { SelectField, TextAreaField, TextField, type Errors } from "@/components/modal/form";
import { accountBalance, goalProgress, isValidDate, parseAmount, type Goal, type GoalStatus } from "@/lib/domain";

function StatusBadge({ s }: { s: GoalStatus }) {
  if (s === "Aktif") return <Badge kind="ok" icon="dot">Aktif</Badge>;
  if (s === "Selesai") return <Badge kind="ok" icon="check">Selesai</Badge>;
  if (s === "Dijeda") return <Badge kind="wn" icon="pause">Dijeda</Badge>;
  if (s === "Dibatalkan") return <Badge kind="mu" icon="x">Dibatalkan</Badge>;
  return <Badge kind="in" icon="clock">Direncanakan</Badge>;
}

export function GoalsView() {
  const { data, today, repos, refresh, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const [sel, setSel] = useState("g1");
  const g = data.goals.find((x) => x.id === sel) ?? data.goals[0];
  const progress = (x: Goal) => {
    const a = data.accounts.find((ac) => ac.id === x.linkedAccountId);
    return goalProgress(x, a ? accountBalance(a, data.transactions) : undefined);
  };

  function goalDialog(id?: string) {
    const e0 = id ? data.goals.find((x) => x.id === id) : undefined;
    dlg.open({
      title: e0 ? "Ubah tujuan" : "Tujuan baru", wide: true, submit: "Simpan",
      initial: e0
        ? { n: e0.name, d: e0.description, cat: e0.category, st: e0.status, due: e0.dueDate, method: e0.method, target: String(e0.target ?? ""), unit: e0.unit ?? "", cur: String(e0.current ?? 0) }
        : { n: "", d: "", cat: "Keuangan", st: "Aktif", due: "2027-06-30", method: "milestone", target: "", unit: "", cur: "0" },
      render: (f) => (
        <>
          <TextField name="n" label="Nama tujuan" req />
          <TextAreaField name="d" label="Deskripsi" />
          <div className="row2">
            <SelectField name="cat" label="Kategori" options={["Keuangan", "Karier", "Kesehatan", "Belajar", "Keluarga", "Pribadi"]} />
            <SelectField name="st" label="Status" options={["Direncanakan", "Aktif", "Dijeda", "Selesai", "Dibatalkan"]} />
          </div>
          <div className="row2">
            <TextField name="due" label="Tanggal target" type="date" req />
            <SelectField name="method" label="Ukuran keberhasilan" options={[["milestone", "Milestone selesai"], ["nilai", "Nilai terukur"]]} />
          </div>
          {f.str("method") === "nilai" && !e0?.linkedAccountId && (
            <>
              <div className="row2">
                <TextField name="target" label="Nilai target" req num />
                <TextField name="unit" label="Satuan" req placeholder="km, kg, Rp" />
              </div>
              <TextField name="cur" label="Nilai saat ini" num />
            </>
          )}
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.n).trim()) e.n = "Nama tujuan wajib diisi.";
        if (!isValidDate(String(d.due))) e.due = "Tanggal target wajib diisi dengan benar.";
        const measured = d.method === "nilai" && !e0?.linkedAccountId;
        let tg = 0, cu = 0;
        if (measured) {
          tg = parseAmount(d.target);
          if (isNaN(tg) || tg <= 0) e.target = "Target harus angka lebih dari 0.";
          if (!String(d.unit).trim()) e.unit = "Satuan wajib diisi.";
          cu = parseAmount(d.cur || "0");
          if (isNaN(cu) || cu < 0) e.cur = "Nilai saat ini harus angka 0 atau lebih.";
        }
        if (Object.keys(e).length) return e;
        const rec: Partial<Goal> = { name: String(d.n).trim(), description: String(d.d).trim(), category: String(d.cat), status: d.st as GoalStatus, dueDate: String(d.due), method: d.method as Goal["method"] };
        if (measured) { rec.target = tg; rec.unit = String(d.unit).trim(); rec.current = cu; }
        if (e0) {
          await repos.goals.update(e0.id, { ...rec, log: e0.status !== d.st ? [[today, `Status diubah ke ${d.st}`], ...e0.log] : e0.log });
        } else {
          const created = await repos.goals.create({ ...(rec as Omit<Goal, "id" | "milestones" | "log">), milestones: [], log: [[today, "Tujuan dibuat"]] });
          setSel(created.id);
        }
        await refresh();
        toast("Tujuan tersimpan");
      },
    });
  }

  function milestoneDialog(gid: string, mid?: string) {
    const goal = data.goals.find((x) => x.id === gid)!;
    const m = mid ? goal.milestones.find((x) => x.id === mid) : undefined;
    dlg.open({
      title: m ? "Ubah milestone" : "Milestone baru", submit: "Simpan", initial: m ? { t: m.title, due: m.dueDate } : { t: "", due: "" },
      render: () => (<><TextField name="t" label="Nama milestone" req /><TextField name="due" label="Tanggal target" type="date" /></>),
      onSubmit: async (d) => {
        const e: Errors = {};
        if (!String(d.t).trim()) e.t = "Nama milestone wajib diisi.";
        if (d.due && !isValidDate(String(d.due))) e.due = "Tanggal tidak valid.";
        if (Object.keys(e).length) return e;
        const title = String(d.t).trim(), dueDate = String(d.due);
        if (m) await repos.goals.update(gid, { milestones: goal.milestones.map((x) => (x.id === m.id ? { ...x, title, dueDate } : x)) });
        else await repos.goals.update(gid, { milestones: [...goal.milestones, { id: `m${Date.now()}`, title, dueDate, done: false }], log: [[today, `Milestone "${title}" ditambahkan`], ...goal.log] });
        await refresh();
        toast("Milestone tersimpan");
      },
    });
  }

  function valueDialog(goal: Goal) {
    dlg.open({
      title: `Perbarui nilai: ${goal.name}`, submit: "Simpan", initial: { cur: String(goal.current ?? 0) },
      render: () => <TextField name="cur" label={`Nilai saat ini (${goal.unit})`} req num hint={`Target ${goal.target} ${goal.unit}`} />,
      onSubmit: async (d) => {
        const c = parseAmount(d.cur);
        if (isNaN(c) || c < 0) return { cur: "Nilai harus angka 0 atau lebih." };
        const next = { ...goal, current: c };
        await repos.goals.update(goal.id, { current: c, log: [[today, `Nilai diperbarui ke ${c} ${goal.unit}`], ...goal.log] });
        await refresh();
        toast(`Progres diperbarui: ${goalProgress(next).pct}%`);
      },
    });
  }

  async function toggleMilestone(goal: Goal, mid: string) {
    const m = goal.milestones.find((x) => x.id === mid)!;
    const done = !m.done;
    const milestones = goal.milestones.map((x) => (x.id === mid ? { ...x, done, doneOn: done ? today : undefined } : x));
    await repos.goals.update(goal.id, { milestones, log: [[today, `Milestone "${m.title}" ${done ? "selesai" : "dibuka kembali"}`], ...goal.log] });
    await refresh();
    toast(`Progres ${goal.name}: ${goalProgress({ ...goal, milestones }).pct}%`);
  }

  const detail = () => {
    if (!g) return <Empty>Belum ada tujuan.</Empty>;
    const p = progress(g);
    const linked = data.tasks.filter((t) => t.goalId === g.id);
    return (
      <section className="w" aria-label="Detail tujuan">
        <div className="wh"><div><h2>{g.name}</h2><p>{g.category} · target {fmt(g.dueDate)}</p></div><StatusBadge s={g.status} /></div>
        {g.description && <p style={{ marginBottom: 12, color: "#d9d1e4" }}>{g.description}</p>}
        <div className="stat" style={{ marginBottom: 12 }}>
          <span>Progres ({g.method === "milestone" ? "metode milestone" : "metode nilai terukur"})</span>
          <b>{p.pct}%</b>
          <div className="bar" style={{ margin: "8px 0" }} role="progressbar" aria-label="Progres tujuan" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${p.pct}%` }} /></div>
          <span>{p.label}{g.linkedAccountId ? ` · terhubung ke saldo akun ${data.accounts.find((a) => a.id === g.linkedAccountId)?.name}` : ""}</span>
        </div>
        {g.method === "nilai" && !g.linkedAccountId && (
          <button type="button" className="btn sm" style={{ marginBottom: 12, alignSelf: "flex-start" }} onClick={() => valueDialog(g)}><Icon name="edit" size={14} /> Perbarui nilai saat ini</button>
        )}
        {g.method === "milestone" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <h3 style={{ fontSize: 14 }}>Milestone</h3>
              <button type="button" className="btn sm" onClick={() => milestoneDialog(g.id)}><Icon name="plus" size={14} /> Milestone</button>
            </div>
            <div className="list">
              {g.milestones.map((m) => (
                <div className={`li ${m.done ? "done" : ""}`} key={m.id}>
                  <Check on={m.done} label={`${m.done ? "Batalkan milestone" : "Selesaikan milestone"}: ${m.title}`} onToggle={() => toggleMilestone(g, m.id)} />
                  <div className="grow">
                    <div className="t">{m.title}</div>
                    <div className="s">{m.done ? `Selesai ${fmt(m.doneOn)}` : `Target ${fmt(m.dueDate)}`}{!m.done && m.dueDate && m.dueDate < today ? " · Lewat tenggat" : ""}</div>
                  </div>
                  <button type="button" className="ibtn" onClick={() => milestoneDialog(g.id, m.id)} aria-label={`Ubah milestone ${m.title}`}><Icon name="edit" size={15} /></button>
                  <button type="button" className="ibtn" aria-label={`Hapus milestone ${m.title}`}
                    onClick={() => dlg.confirm("Hapus milestone?", <><b>{m.title}</b> akan dihapus dan progres tujuan dihitung ulang.</>, "Hapus", async () => {
                      await repos.goals.update(g.id, { milestones: g.milestones.filter((x) => x.id !== m.id) }); await refresh();
                    })}><Icon name="trash" size={15} /></button>
                </div>
              ))}
              {!g.milestones.length && <Empty>Belum ada milestone. Tambahkan langkah terukur pertama.</Empty>}
            </div>
          </>
        )}
        <h3 style={{ fontSize: 14, margin: "14px 0 4px" }}>Terhubung (Should)</h3>
        <div className="chips">
          {linked.map((t) => <span className="chip" key={t.id}><Icon name="tasks" size={12} /> {t.title}</span>)}
          {g.id === "g3" && <span className="chip"><Icon name="flame" size={12} /> Olahraga 30 menit</span>}
          {!linked.length && g.id !== "g3" && <span className="sub">Belum ada tugas/habit terhubung.</span>}
        </div>
        <h3 style={{ fontSize: 14, margin: "14px 0 4px" }}>Riwayat perubahan (Should)</h3>
        <div className="list">
          {g.log.map((l, i) => <div className="li" key={i}><span className="sub" style={{ width: 92 }}>{fmt(l[0])}</span><span className="t">{l[1]}</span></div>)}
          {!g.log.length && <div className="sub">Belum ada riwayat.</div>}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={() => goalDialog(g.id)}><Icon name="edit" size={15} /> Ubah tujuan</button>
          <button type="button" className="btn dng" onClick={() => dlg.confirm("Hapus tujuan?", <><b>{g.name}</b> beserta milestone dan riwayatnya akan dihapus. Tugas terkait tetap ada.</>, "Hapus", async () => {
            for (const t of data.tasks.filter((k) => k.goalId === g.id)) await repos.tasks.update(t.id, { goalId: undefined });
            await repos.goals.remove(g.id); await refresh(); setSel(""); toast("Tujuan dihapus", "trash");
          })}><Icon name="trash" size={15} /> Hapus</button>
        </div>
      </section>
    );
  };

  return (
    <>
      <PageHead sub="Tujuan, milestone, dan progres. Pilih tujuan untuk meninjau (alur 3).">
        <button type="button" className="btn pri keep" onClick={() => goalDialog()}><Icon name="plus" size={15} /><span className="lb">Tujuan baru</span></button>
      </PageHead>
      <div className="split">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {data.goals.map((x) => {
            const p = progress(x);
            const on = x.id === g?.id;
            return (
              <button key={x.id} type="button" className="w" aria-pressed={on} onClick={() => setSel(x.id)}
                style={{ textAlign: "left", borderColor: on ? "var(--ac2)" : "var(--bd)", background: on ? "#241b31" : undefined, cursor: "pointer", padding: 14 }}>
                <span style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}><b style={{ fontSize: 14.5 }}>{x.name}</b><StatusBadge s={x.status} /></span>
                <span className="sub" style={{ margin: "4px 0 8px", display: "block" }}>{x.category} · target {fmt(x.dueDate)}</span>
                <span className="bar" style={{ display: "block" }}><i style={{ width: `${p.pct}%`, display: "block" }} /></span>
                <span className="sub" style={{ display: "block", marginTop: 5 }}>{p.pct}% · {p.label}</span>
              </button>
            );
          })}
        </div>
        {detail()}
      </div>
    </>
  );
}
