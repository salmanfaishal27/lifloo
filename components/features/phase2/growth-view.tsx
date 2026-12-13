"use client";

import { Badge } from "@/components/ui/badge";
import { Empty, PageHead, Phase2Note, Widget } from "@/components/ui/blocks";
import { Metric } from "@/components/ui/metric";
import { useApp } from "@/components/providers/app-provider";

export function GrowthView() {
  const { data, fmt, mode } = useApp();
  const demo = mode !== "supabase";
  return (
    <>
      <PageHead sub="Career, skills, learning plans, certifications, and applications." />
      <Phase2Note>{demo ? "The data below is sample data; edit/delete features are coming." : "Growth is not connected yet; a Notion connection is planned."}</Phase2Note>
      <div className="cols">
        <Widget title="Skills" sub="Self-assessed levels">
          {!data.skills.length && <Empty>No skills yet.</Empty>}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {data.skills.map((s) => <Metric key={s[0]} label={s[0]} value={`${s[1]}%`} pct={s[1]} />)}
          </div>
        </Widget>
        {demo && <Widget title="Learning plan" sub="Module progress">
          <Metric label="Product Analytics course (6 of 10 modules)" value="60%" pct={60} />
          <div style={{ height: 12 }} />
          <Metric label="Book: Thinking, Fast and Slow (210 of 499 pages)" value="42%" pct={42} />
          <h3 style={{ fontSize: 14, margin: "16px 0 4px" }}>Certifications</h3>
          <div className="list">
            <div className="li"><span className="grow t">Google Data Analytics</span><Badge kind="ok" icon="check">Completed Sep 2026</Badge></div>
            <div className="li"><span className="grow t">AWS Cloud Practitioner</span><Badge kind="in" icon="clock">Target Feb 2027</Badge></div>
          </div>
        </Widget>}
        <Widget title="Job applications" sub="Process status (Could)" className="s2">
          {!data.applications.length && <Empty>No applications yet.</Empty>}
          <div className="list">
            {data.applications.map((a) => (
              <div className="li" key={a.company}>
                <div className="grow"><div className="t">{a.company}</div><div className="s">{a.role} · updated {fmt(a.updatedOn)}</div></div>
                {a.status === "Rejected" ? <Badge kind="er" icon="x">Rejected</Badge> : a.status === "Submitted" ? <Badge kind="mu" icon="mail">Submitted</Badge> : <Badge kind="ac" icon="clock">{a.status}</Badge>}
              </div>
            ))}
          </div>
        </Widget>
      </div>
    </>
  );
}
