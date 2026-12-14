"use client";

import { useEffect, useState } from "react";
import { Alert, Check, Empty } from "@/components/ui/blocks";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { dayEntries, dayHasEntries, monthGrid, monthSpan, shiftMonth, MONTHS_LONG, rp, type AgendaItem } from "@/lib/domain";
import { userMessage } from "@/lib/repositories/errors";
import { useEventDialogs } from "./agenda-dialog";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Tab Calendar: grid bulan + isi hari (agenda + tugas jatuh tempo + tagihan jatuh tempo). Data bulan dimuat lewat `agenda.range`. */
export function CalendarTab() {
  const { data, today, repos, fmt } = useApp();
  const toast = useToast();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [sel, setSel] = useState(today);
  const [items, setItems] = useState<AgendaItem[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const unavailable = data.modules?.agenda === false;
  const { eventDialog, deleteEvent, toggleDone } = useEventDialogs(() => setTick((n) => n + 1));

  // Muat agenda untuk seluruh grid bulan yang tampil (juga di luar jendela snapshot). Dimuat ulang saat snapshot/tick berubah.
  useEffect(() => {
    let live = true;
    const { from, to } = monthSpan(month);
    repos.agenda.range(from, to).then(
      (l) => { if (live) { setItems(l); setLoadFailed(false); } },
      () => { if (live) { setItems(null); setLoadFailed(true); } },
    );
    return () => { live = false; };
  }, [month, repos, data.agenda, tick]);

  const agenda = items ?? data.agenda;
  const view = { agenda, tasks: data.tasks, bills: data.bills };
  const [y, m] = month.split("-").map(Number);
  const entries = dayEntries(sel, view);

  async function tickDone(a: AgendaItem) {
    try { await toggleDone(a); } catch (e) { toast(userMessage(e), "alert"); }
  }

  return (
    <>
      {unavailable && (
        <Alert kind="wn" icon="alert" role="alert">
          <b>The agenda database is not available.</b> Events cannot be saved right now and the calendar shows only tasks and bills. Nothing you add will be kept.
        </Alert>
      )}
      {loadFailed && !unavailable && (
        <Alert kind="wn" icon="alert" role="alert">Could not load events for this month. Tasks and bills are still shown; try changing the month or reloading.</Alert>
      )}
      <div className="split">
        <section className="w" aria-label="Month calendar">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <b>{MONTHS_LONG[m - 1]} {y}</b>
            <span>
              <button type="button" className="btn sm" onClick={() => { setMonth(today.slice(0, 7)); setSel(today); }} aria-label="Go to today">Today</button>
              <button type="button" className="ibtn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month"><Icon name="chl" size={16} /></button>
              <button type="button" className="ibtn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month"><Icon name="chr" size={16} /></button>
            </span>
          </div>
          <div className="cal">
            {DOW.map((x) => <span key={x} className="dn">{x}</span>)}
            {monthGrid(month).flat().map((c) => {
              const ev = dayHasEntries(c.date, view);
              return c.inMonth ? (
                <button key={c.date} type="button" className={`cd ${c.date === today ? "td" : ""}`} aria-pressed={c.date === sel} onClick={() => setSel(c.date)}
                  aria-label={`${c.day} ${MONTHS_LONG[m - 1]} ${y}${c.date === today ? ", today" : ""}${ev ? ", has events" : ""}`}>
                  {c.day}{ev && <i />}
                </button>
              ) : <span key={c.date} aria-hidden="true" />;
            })}
          </div>
          <p className="sub" style={{ marginTop: 10 }}><Icon name="dot" size={10} /> A small dot means an event, task, or bill is due.</p>
        </section>

        <section className="w" aria-label={`Day ${sel}`}>
          <div className="sub" style={{ marginBottom: 8, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <b style={{ color: "var(--tx)" }}>{fmt(sel)}</b>
            {sel === today && <Badge kind="ac">Today</Badge>}
            <button type="button" className="btn sm" onClick={() => eventDialog({ date: sel })}><Icon name="plus" size={13} /> New event</button>
          </div>
          <div className="list">
            {entries.map((x) => {
              const a = x.kind === "agenda" ? agenda.find((i) => i.id === x.id) : undefined;
              return (
                <div className={`li ${x.done ? "done" : ""}`} key={`${x.kind}${x.id}`}>
                  {a ? <Check on={a.done} label={`${a.done ? "Mark as not done" : "Mark as done"}: ${a.title}`} onToggle={() => tickDone(a)} /> : <Icon name={x.kind === "task" ? "tasks" : "receipt"} size={16} />}
                  <div className="grow">
                    <div className="t">{x.title}</div>
                    <div className="s">{x.kind === "agenda" ? (x.time ? x.time : "All day") : x.kind === "task" ? `Task due${x.sub ? ` · ${x.sub}` : ""}` : `Bill due${data.bills.find((b) => b.id === x.id) ? ` · ${rp(data.bills.find((b) => b.id === x.id)!.amount)}` : ""}`}</div>
                  </div>
                  {a && <>
                    <button type="button" className="ibtn" onClick={() => eventDialog({ item: a })} aria-label={`Edit event ${a.title}`}><Icon name="edit" size={16} /></button>
                    <button type="button" className="ibtn" onClick={() => deleteEvent(a)} aria-label={`Delete event ${a.title}`}><Icon name="trash" size={16} /></button>
                  </>}
                </div>
              );
            })}
            {!entries.length && <Empty>Nothing on this day. Add an event to plan it.</Empty>}
          </div>
        </section>
      </div>
    </>
  );
}
