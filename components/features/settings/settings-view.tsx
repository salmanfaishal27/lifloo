"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Empty, PageHead, Tabs, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { FormError, TextField, useForm, type Errors } from "@/components/modal/form";
import { useLayoutDialog } from "@/components/features/overview/overview-view";
import { endDemoSession } from "@/lib/auth/demo-session";
import { formatDate, rp, type BackupRecord, type Preferences, type Snapshot } from "@/lib/domain";

type STab = "pref" | "sec" | "priv" | "data";

/* ---------- ekspor ---------- */
type Dataset = "transaksi" | "tugas" | "habit" | "tujuan" | "jurnal";
function buildExport(d: Snapshot, ds: Dataset, format: "csv" | "json", today: string): string {
  const acc = (id?: string) => d.accounts.find((a) => a.id === id)?.name ?? "";
  const sets: Record<Dataset, { h: string[]; rows: () => (string | number)[][]; json: () => unknown }> = {
    transaksi: { h: ["id", "tanggal", "jenis", "nominal", "akun", "akun_tujuan", "kategori", "subkategori", "catatan"], rows: () => d.transactions.map((t) => [t.id, t.date, t.kind, t.amount, acc(t.accountId), acc(t.toAccountId), t.category, t.subcategory, t.note]), json: () => d.transactions },
    tugas: { h: ["id", "judul", "status", "prioritas", "area", "deadline"], rows: () => d.tasks.map((t) => [t.id, t.title, t.status, t.priority, t.area, t.dueDate]), json: () => d.tasks },
    habit: { h: ["habit", "tanggal", "catatan", "waktu"], rows: () => d.checkins.map((c) => [d.habits.find((h) => h.id === c.habitId)?.name ?? "", c.date, c.note, c.time]), json: () => d.checkins },
    tujuan: { h: ["id", "nama", "kategori", "status", "target_tanggal"], rows: () => d.goals.map((g) => [g.id, g.name, g.category, g.status, g.dueDate]), json: () => d.goals },
    jurnal: { h: ["tanggal", "judul", "mood", "tag", "isi"], rows: () => d.journal.map((j) => [j.date, j.title, j.mood || "", j.tags.join("|"), j.text]), json: () => d.journal },
  };
  const s = sets[ds];
  if (format === "json") return JSON.stringify({ app: "LIFLOO", versi: 1, diekspor: today, dataset: ds, data: s.json() }, null, 2);
  const q = (x: unknown) => `"${String(x ?? "").replace(/"/g, '""')}"`;
  return [s.h.join(","), ...s.rows().map((r) => r.map(q).join(","))].join("\n");
}

function ExportBody({ initialFormat, onClose }: { initialFormat: "csv" | "json"; onClose: () => void }) {
  const { data, today } = useApp();
  const toast = useToast();
  const [ds, setDs] = useState<Dataset>("transaksi");
  const [fm, setFm] = useState<"csv" | "json">(initialFormat);
  const text = buildExport(data, ds, fm, today);
  return (
    <>
      <div className="row2">
        <div className="fld"><label htmlFor="ex_ds">Dataset</label>
          <select id="ex_ds" className="in" value={ds} onChange={(e) => setDs(e.target.value as Dataset)}>
            {[["transaksi", "Transaksi"], ["tugas", "Tugas"], ["habit", "Check-in habit"], ["tujuan", "Tujuan"], ["jurnal", "Jurnal"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></div>
        <div className="fld"><label htmlFor="ex_f">Format</label>
          <select id="ex_f" className="in" value={fm} onChange={(e) => setFm(e.target.value as "csv" | "json")}><option value="csv">CSV</option><option value="json">JSON</option></select></div>
      </div>
      <p className="sub" style={{ marginBottom: 8 }}>lifloo-{ds}-{today}.{fm} · {text.split("\n").length} baris · {Math.max(1, Math.round((text.length / 1024) * 10) / 10)} KB</p>
      <pre tabIndex={0} aria-label="Pratinjau isi file">{text.slice(0, 2400)}{text.length > 2400 ? "\n…" : ""}</pre>
      <div className="df" style={{ marginTop: 12 }}>
        <button type="button" className="btn" onClick={onClose}>Tutup</button>
        <button type="button" className="btn pri" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Isi file disalin ke papan klip"), () => toast("Penyalinan ditolak oleh browser", "alert"))}>
          <Icon name="file" size={15} /> Salin isi file
        </button>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>Di aplikasi nyata tombol ini mengunduh file. Pratinjau ini memakai data contoh yang sedang tampil.</p>
    </>
  );
}

function RestoreConfirm() {
  const f = useForm();
  return (
    <>
      <label className="chk"><input type="checkbox" checked={f.str("ok") === "1"} onChange={(e) => f.set("ok", e.target.checked ? "1" : "")} /> Saya mengerti dan ingin melanjutkan</label>
      <FormError name="ok" />
    </>
  );
}

export function SettingsView({ initialTab = "pref" }: { initialTab?: STab }) {
  const { data, repos, refresh, today } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const router = useRouter();
  const openLayout = useLayoutDialog();
  const [tab, setTab] = useState<STab>(initialTab);
  const p = data.workspace.prefs;

  async function setPref(patch: Partial<Preferences>) {
    await repos.workspace.update({ prefs: { ...p, ...patch } });
    await refresh();
    toast("Preferensi tersimpan");
  }

  function pwDialog() {
    dlg.open({
      title: "Ubah kata sandi", submit: "Simpan kata sandi", initial: {},
      render: () => (
        <>
          <TextField name="old" label="Kata sandi saat ini" type="password" req />
          <TextField name="n1" label="Kata sandi baru" type="password" req hint="Minimal 8 karakter" />
          <TextField name="n2" label="Ulangi kata sandi baru" type="password" req />
        </>
      ),
      onSubmit: (d) => {
        const e: Errors = {};
        if (!d.old) e.old = "Masukkan kata sandi saat ini.";
        if (String(d.n1 ?? "").length < 8) e.n1 = "Kata sandi baru minimal 8 karakter.";
        else if (d.n1 === d.old) e.n1 = "Kata sandi baru harus berbeda dari yang lama.";
        if (d.n2 !== d.n1) e.n2 = "Konfirmasi tidak sama dengan kata sandi baru.";
        if (Object.keys(e).length) return e;
        toast("Kata sandi diubah (simulasi). Sesi lain diakhiri.", "lock");
      },
    });
  }

  function restoreDialog(src: { at: string; records: Record<string, number> }) {
    const cur: Record<string, number> = { akun: data.accounts.length, transaksi: data.transactions.length, tugas: data.tasks.length, habit: data.habits.length, tujuan: data.goals.length, jurnal: data.journal.length };
    dlg.open({
      title: "Validasi sebelum pemulihan", wide: true, submit: "Pulihkan data", danger: true, initial: { ok: "" },
      render: () => (
        <>
          <p className="sub" style={{ marginBottom: 10 }}>Sumber: <b>{src.at}</b></p>
          <div className="list" style={{ marginBottom: 12 }}>
            {["Format file dapat dibaca", "Versi skema cocok (v1)", "Checksum integritas valid", "Relasi data lengkap (akun, kategori, tujuan)"].map((x) => (
              <div className="li" key={x}><Icon name="check" size={16} /><span className="t grow">{x}</span><Badge kind="ok" icon="check">Lulus</Badge></div>
            ))}
          </div>
          <div className="card" style={{ marginBottom: 12, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <caption className="sr">Perbandingan jumlah data</caption>
              <thead><tr><th style={{ textAlign: "left", padding: 4 }}>Data</th><th style={{ textAlign: "right", padding: 4 }}>Saat ini</th><th style={{ textAlign: "right", padding: 4 }}>Backup</th></tr></thead>
              <tbody>{Object.keys(cur).map((k) => <tr key={k}><td style={{ padding: 4 }}>{k}</td><td style={{ textAlign: "right", padding: 4 }}>{cur[k]}</td><td style={{ textAlign: "right", padding: 4 }}>{src.records[k] ?? "–"}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="al wn"><Icon name="alert" size={16} /><div>Pemulihan <b>menimpa data saat ini</b>. Salinan otomatis dibuat lebih dulu agar bisa dibatalkan. (Simulasi: data contoh tidak benar-benar diganti.)</div></div>
          <RestoreConfirm />
        </>
      ),
      onSubmit: async (d) => {
        if (!d.ok) return { ok: "Centang pernyataan ini untuk melanjutkan pemulihan." };
        await repos.workspace.addBackup({ at: `${today} 09:41`, size: "412 KB", auto: true, records: cur });
        await refresh();
        dlg.open({
          title: "Pemulihan selesai", nofoot: true,
          render: (f) => (
            <>
              <div className="al ok"><Icon name="check" size={16} /><div>Data dipulihkan dari <b>{src.at}</b>. Salinan sebelum pemulihan tersimpan di daftar backup.</div></div>
              <div className="list">
                {["Jumlah record sesuai backup", "Saldo akun dihitung ulang dan cocok", "Tidak ada relasi yatim (tanpa akun/kategori)"].map((x) => (
                  <div className="li" key={x}><Icon name="check" size={16} /><span className="t grow">{x}</span><Badge kind="ok" icon="check">Valid</Badge></div>
                ))}
              </div>
              <div className="df" style={{ marginTop: 12 }}><button type="button" className="btn pri" onClick={f.close}>Selesai</button></div>
            </>
          ),
        });
        return "keep";
      },
    });
  }

  function onRestoreFile(file: File | undefined, input: HTMLInputElement) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const j = JSON.parse(String(reader.result));
        const keys = ["transaksi", "tugas", "habit", "tujuan", "jurnal"];
        const src = j.data ?? j;
        if (!keys.some((k) => k in src || k in (j.rec ?? {})) && !j.rec) throw new Error("struktur");
        const records: Record<string, number> = j.rec ?? Object.fromEntries(keys.map((k) => [k, Array.isArray(src[k]) ? src[k].length : 0]));
        restoreDialog({ at: file.name, records });
      } catch {
        dlg.open({
          title: "File tidak dapat dipulihkan", nofoot: true,
          render: (f) => (
            <>
              <div className="al" role="alert"><Icon name="alert" size={16} /><div><b>Validasi gagal.</b> {file.name} bukan backup LIFLOO yang valid (format atau struktur tidak dikenali). Data Anda tidak diubah.</div></div>
              <div className="df"><button type="button" className="btn pri" onClick={f.close}>Mengerti</button></div>
            </>
          ),
        });
      }
      input.value = "";
    };
    reader.readAsText(file);
  }

  const openExport = (f: "csv" | "json") => dlg.open({ title: `Ekspor data ${f.toUpperCase()}`, wide: true, nofoot: true, render: (fm) => <ExportBody initialFormat={f} onClose={fm.close} /> });
  const backups: BackupRecord[] = data.workspace.backups;
  const logout = () => { endDemoSession(); router.push("/login?keluar=1"); };
  const sel = (id: string, label: string, hint: React.ReactNode, value: string, opts: [string, string][], onChange: (v: string) => void, disabled?: string[]) => (
    <div className="fld"><label htmlFor={id}>{label}</label>
      <select id={id} className="in" value={value} onChange={(e) => onChange(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v} disabled={disabled?.includes(v)}>{l}</option>)}</select>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
  const scopeRows: [keyof Preferences["aiScope"], string][] = [["tx", "Transaksi keuangan"], ["task", "Tugas"], ["hab", "Habit"], ["jr", "Jurnal (sangat pribadi)"]];

  return (
    <>
      <PageHead sub="Preferensi, keamanan, privasi, backup, ekspor, dan restore." />
      <Tabs<STab> value={tab} onChange={setTab} tabs={[{ key: "pref", label: "Preferensi" }, { key: "sec", label: "Keamanan" }, { key: "priv", label: "Privasi & AI" }, { key: "data", label: "Data & backup" }]} />
      {tab === "pref" && (
        <div className="cols">
          <Widget title="Preferensi umum" sub="Tersimpan otomatis saat diubah">
            {sel("p_tz", "Zona waktu", "Tanggal disimpan dan ditampilkan dengan zona waktu ini secara konsisten.", p.timezone,
              [["Asia/Jakarta", "WIB · Asia/Jakarta (UTC+7)"], ["Asia/Makassar", "WITA · Asia/Makassar (UTC+8)"], ["Asia/Jayapura", "WIT · Asia/Jayapura (UTC+9)"]], (v) => setPref({ timezone: v }))}
            {sel("p_df", "Format tanggal", <>Contoh pratinjau: <b>{formatDate(today, p.dateFormat)}</b></>, p.dateFormat,
              [["short", "12 Des 2026"], ["dmy", "12/12/2026"], ["iso", "2026-12-12"]], (v) => setPref({ dateFormat: v as Preferences["dateFormat"] }))}
            {sel("p_cur", "Mata uang", <>Contoh: {rp(1250000)}. Multi-mata-uang adalah keputusan terbuka.</>, "IDR",
              [["IDR", "IDR — Rupiah (Rp)"], ["USD", "USD — Dolar AS (pertimbangan, belum MVP)"], ["EUR", "EUR — Euro (pertimbangan, belum MVP)"]], () => {}, ["USD", "EUR"])}
            {sel("p_de", "Kepadatan tampilan", null, p.density, [["nyaman", "Nyaman"], ["padat", "Padat"]], (v) => setPref({ density: v as Preferences["density"] }))}
          </Widget>
          <Widget title="Tata letak Overview" sub="Widget dapat disembunyikan atau diatur ulang">
            <p style={{ marginBottom: 10, color: "#d9d1e4" }}>{data.workspace.widgets.filter((w) => w.on).length} dari {data.workspace.widgets.length} widget tampil.</p>
            <button type="button" className="btn" style={{ alignSelf: "flex-start" }} onClick={openLayout}><Icon name="layout" size={15} /> Atur Layout</button>
          </Widget>
        </div>
      )}
      {tab === "sec" && (
        <div className="cols">
          <Widget title="Ubah kata sandi" sub="Minimal 8 karakter, berbeda dari yang lama">
            <button type="button" className="btn pri" style={{ alignSelf: "flex-start" }} onClick={pwDialog}><Icon name="lock" size={15} /> Ubah kata sandi</button>
            <p className="sub" style={{ marginTop: 10 }}>Lupa kata sandi? Alur reset tersedia dari halaman masuk. (Autentikasi nyata belum dibuat — semua alur ini simulasi.)</p>
          </Widget>
          <Widget title="Sesi & perangkat" sub="Perangkat yang diizinkan (Could)">
            <div className="list">
              {data.workspace.devices.map((v) => (
                <div className="li" key={v.id}>
                  <Icon name="phone" size={17} />
                  <div className="grow"><div className="t">{v.name}</div><div className="s">{v.lastActive}</div></div>
                  {v.current ? <Badge kind="ok" icon="check">Perangkat ini</Badge>
                    : <button type="button" className="btn sm" onClick={async () => { await repos.workspace.update({ devices: data.workspace.devices.filter((x) => x.id !== v.id) }); await refresh(); toast("Perangkat dikeluarkan", "out"); }}>Keluarkan</button>}
                </div>
              ))}
              {data.workspace.devices.length === 0 && <Empty>Tidak ada perangkat lain.</Empty>}
            </div>
            <button type="button" className="btn dng" style={{ marginTop: 10, alignSelf: "flex-start" }} onClick={logout}><Icon name="out" size={15} /> Keluar dari perangkat ini</button>
          </Widget>
        </div>
      )}
      {tab === "priv" && (
        <section className="w" style={{ maxWidth: 640 }} aria-label="Privasi dan izin AI">
          <div className="wh"><div><h2>Privasi &amp; izin AI</h2><p>Data pribadi tidak dikirim ke layanan eksternal tanpa persetujuan</p></div></div>
          <div className="sw">
            <div><b>Aktifkan asisten AI</b><div className="sub">Fase 3. Bila mati, tidak ada data yang dikirim.</div></div>
            <input type="checkbox" role="switch" aria-label="Aktifkan asisten AI" checked={p.aiEnabled} onChange={(e) => setPref({ aiEnabled: e.target.checked })} />
          </div>
          {scopeRows.map(([k, l]) => (
            <div className="sw" key={k} style={p.aiEnabled ? undefined : { opacity: 0.65 }}>
              <div><b>{l}</b><div className="sub">{k === "jr" ? "Isi jurnal tidak dikirim tanpa izin yang jelas." : "Izinkan AI membaca kategori ini"}</div></div>
              <input type="checkbox" role="switch" aria-label={`Izinkan AI membaca ${l}`} checked={p.aiScope[k]} disabled={!p.aiEnabled} onChange={(e) => setPref({ aiScope: { ...p.aiScope, [k]: e.target.checked } })} />
            </div>
          ))}
        </section>
      )}
      {tab === "data" && (
        <div className="cols">
          <Widget title="Backup" sub="Salinan data untuk pemulihan">
            {sel("p_bs", "Jadwal backup otomatis", null, p.backupSchedule, [["harian", "Harian · 02:00"], ["mingguan", "Mingguan · Minggu 02:00"], ["mati", "Nonaktif (hanya manual)"]], (v) => setPref({ backupSchedule: v as Preferences["backupSchedule"] }))}
            <button type="button" className="btn pri" style={{ alignSelf: "flex-start" }} onClick={async () => {
              await repos.workspace.addBackup({ at: `${today} 09:41`, size: "418 KB", auto: false, records: { akun: data.accounts.length, transaksi: data.transactions.length, tugas: data.tasks.length, habit: data.habits.length, tujuan: data.goals.length, jurnal: data.journal.length } });
              await refresh(); toast("Backup manual dibuat (09:41)", "dl");
            }}><Icon name="dl" size={15} /> Buat backup sekarang</button>
            <div className="list" style={{ marginTop: 12 }}>
              {backups.map((b) => (
                <div className="li" key={b.id}>
                  <Icon name="file" size={17} />
                  <div className="grow"><div className="t">{b.at} {b.auto ? "(otomatis)" : "(manual)"}</div><div className="s">{b.size} · {Object.values(b.records).reduce((a, x) => a + x, 0)} record</div></div>
                  <button type="button" className="btn sm" onClick={() => restoreDialog({ at: b.at, records: b.records })}>Pulihkan…</button>
                </div>
              ))}
            </div>
          </Widget>
          <Widget title="Ekspor data" sub="Format umum CSV atau JSON">
            <p style={{ marginBottom: 10, color: "#d9d1e4" }}>Ekspor data inti: transaksi, tugas, habit, tujuan, dan jurnal.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn" onClick={() => openExport("csv")}><Icon name="dl" size={15} /> Ekspor CSV</button>
              <button type="button" className="btn" onClick={() => openExport("json")}><Icon name="dl" size={15} /> Ekspor JSON</button>
            </div>
          </Widget>
          <Widget title="Restore dari file" sub="Validasi dahulu sebelum menimpa data">
            <div className="fld"><label htmlFor="rf">File backup (.json)</label>
              <input id="rf" className="in" type="file" accept=".json,application/json" onChange={(e) => onRestoreFile(e.target.files?.[0], e.target)} />
              <div className="hint">File diperiksa di perangkat ini. Hasil validasi ditampilkan sebelum pemulihan.</div></div>
          </Widget>
        </div>
      )}
    </>
  );
}
