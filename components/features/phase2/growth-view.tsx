"use client";

import { Badge } from "@/components/ui/badge";
import { PageHead, Phase2Note, Widget } from "@/components/ui/blocks";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";

export function GrowthView() {
  const { data, fmt } = useApp();
  return (
    <>
      <PageHead sub="Karier, skill, rencana belajar, sertifikasi, dan lamaran." />
      <Phase2Note>Data di bawah adalah contoh; fitur ubah/hapus menyusul.</Phase2Note>
      <div className="cols">
        <Widget title="Skill" sub="Level yang Anda nilai sendiri">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {data.skills.map((s) => <Metric key={s[0]} label={s[0]} value={`${s[1]}%`} pct={s[1]} />)}
          </div>
        </Widget>
        <Widget title="Rencana belajar" sub="Progres modul">
          <Metric label="Kursus Product Analytics (6 dari 10 modul)" value="60%" pct={60} />
          <div style={{ height: 12 }} />
          <Metric label="Buku: Thinking, Fast and Slow (210 dari 499 hlm)" value="42%" pct={42} />
          <h3 style={{ fontSize: 14, margin: "16px 0 4px" }}>Sertifikasi</h3>
          <div className="list">
            <div className="li"><span className="grow t">Google Data Analytics</span><Badge kind="ok" icon="check">Selesai Sep 2026</Badge></div>
            <div className="li"><span className="grow t">AWS Cloud Practitioner</span><Badge kind="in" icon="clock">Target Feb 2027</Badge></div>
          </div>
        </Widget>
        <Widget title="Lamaran kerja" sub="Status proses (Could)" className="s2">
          <div className="list">
            {data.applications.map((a) => (
              <div className="li" key={a.company}>
                <div className="grow"><div className="t">{a.company}</div><div className="s">{a.role} · diperbarui {fmt(a.updatedOn)}</div></div>
                {a.status === "Ditolak" ? <Badge kind="er" icon="x">Ditolak</Badge> : a.status === "Terkirim" ? <Badge kind="mu" icon="mail">Terkirim</Badge> : <Badge kind="ac" icon="clock">{a.status}</Badge>}
              </div>
            ))}
          </div>
        </Widget>
      </div>
    </>
  );
}
