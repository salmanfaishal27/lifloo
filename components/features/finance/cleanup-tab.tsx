"use client";

import { useMemo, useRef, useState } from "react";
import { Alert, Empty, Stat, Widget } from "@/components/ui/blocks";
import { Icon } from "@/components/ui/icon";
import { useApp } from "@/components/providers/app-provider";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import {
  chunk, previewRules, rp, RULE_TEXT_MAX, RULE_TEXT_MIN, RULES_MAX, UNCATEGORIZED, validateCategoryRules, type CategoryRule, type RulePreview, type Transaction,
} from "@/lib/domain";
import { fetchAllTransactions } from "@/lib/export/paginate";
import { NotConnectedError, userMessage } from "@/lib/repositories/errors";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
type Phase = "idle" | "loading" | "ready" | "applying" | "done" | "error";

/**
 * Finance › Clean-up: aturan "catatan mengandung X -> kategori" untuk pengeluaran yang masih Uncategorized.
 * Alur: muat (berhalaman) -> pratinjau (jumlah + contoh) -> konfirmasi -> terapkan per 200 transaksi dengan progres.
 * Tidak pernah berjalan otomatis; hanya baris yang SAAT INI Uncategorized (pengeluaran) yang dapat berpindah (dijaga juga di database).
 */
export function CleanupTab() {
  const { data, repos, refresh, fmt } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const rules = data.workspace.categoryRules;
  const expenseCats = data.categories.filter((c) => c.kind === "expense" && c.name !== UNCATEGORIZED);

  const [draft, setDraft] = useState({ text: "", category: "", subcategory: "" });
  const [draftErr, setDraftErr] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [rows, setRows] = useState<Transaction[]>([]);
  const [progress, setProgress] = useState("");
  const [err, setErr] = useState("");
  const [missingFn, setMissingFn] = useState(false);
  const [result, setResult] = useState<{ moved: number; planned: number } | null>(null);
  const run = useRef(0);

  const preview: RulePreview = useMemo(() => previewRules(rules, rows), [rules, rows]);
  const busy = phase === "loading" || phase === "applying";

  async function saveRules(next: CategoryRule[]) {
    const v = validateCategoryRules(next);
    if (!v.ok) { setDraftErr(v.error); return false; }
    try { await repos.workspace.update({ categoryRules: v.value }); await refresh(); setDraftErr(""); return true; } catch (e) { setDraftErr(userMessage(e)); return false; }
  }
  async function addRule() {
    const text = draft.text.trim();
    if (text.length < RULE_TEXT_MIN || text.length > RULE_TEXT_MAX) { setDraftErr(`Text must be ${RULE_TEXT_MIN}–${RULE_TEXT_MAX} characters.`); return; }
    if (!draft.category) { setDraftErr("Choose a category."); return; }
    if (rules.length >= RULES_MAX) { setDraftErr(`You can keep at most ${RULES_MAX} rules.`); return; }
    const id = crypto.randomUUID();
    if (await saveRules([...rules, { id, text, category: draft.category, ...(draft.subcategory ? { subcategory: draft.subcategory } : {}) }])) {
      setDraft({ text: "", category: draft.category, subcategory: "" });
      setPhase("idle"); setRows([]); setResult(null);
    }
  }

  async function load() {
    const my = ++run.current;
    setPhase("loading"); setErr(""); setResult(null); setProgress("Loading…");
    try {
      const all = await fetchAllTransactions(
        (cursor) => repos.transactions.page({ category: UNCATEGORIZED, kind: "expense", limit: 500, cursor }),
        { onPage: (i) => { if (my === run.current) setProgress(`Loaded ${i.rows} transactions (${i.pages} ${i.pages === 1 ? "page" : "pages"})…`); } },
      );
      if (my !== run.current) return;
      setRows(all); setPhase("ready"); setProgress("");
    } catch (e) {
      if (my !== run.current) return;
      setErr(e instanceof Error ? e.message : "Could not load transactions."); setPhase("error");
    }
  }

  async function apply() {
    const my = ++run.current;
    const plan = preview.groups.flatMap((g) => chunk(g.matches.map((t) => t.id)).map((ids) => ({ rule: g.rule, ids })));
    const planned = preview.totalMatched;
    let moved = 0;
    setPhase("applying"); setErr(""); setResult(null);
    try {
      for (let i = 0; i < plan.length; i++) {
        if (my !== run.current) return;
        setProgress(`Applying step ${i + 1} of ${plan.length} (${moved} of ${planned} moved)…`);
        const r = await repos.transactions.recategorize({ category: plan[i].rule.category, subcategory: plan[i].rule.subcategory, ids: plan[i].ids });
        moved += r.moved;
        if (i < plan.length - 1) await sleep(300);
      }
      setResult({ moved, planned }); setPhase("done"); setProgress(""); setRows([]);
      await refresh();
      toast(`Moved ${moved} transactions out of Uncategorized.`);
    } catch (e) {
      if (e instanceof NotConnectedError) setMissingFn(true);
      setErr(userMessage(e)); setResult({ moved, planned }); setPhase("error"); setProgress("");
      await refresh().catch(() => {});
    }
  }

  function confirmApply() {
    dlg.open({
      title: "Apply rules?", submit: `Move ${preview.totalMatched} transactions`, danger: true,
      render: () => (
        <>
          <p style={{ marginBottom: 10 }}>This will change the category of <b>{preview.totalMatched}</b> expense {preview.totalMatched === 1 ? "transaction" : "transactions"} that are in <b>{UNCATEGORIZED}</b> now, in steps of at most 200.</p>
          <ul style={{ margin: "0 0 10px 18px" }}>{preview.groups.map((g) => <li key={g.rule.id}>{g.matches.length} × “{g.rule.text}” → {g.rule.category}{g.rule.subcategory ? ` › ${g.rule.subcategory}` : ""}</li>)}</ul>
          <p className="sub">Other categories are never touched. If a step fails, the steps already done stay done; nothing else changes. There is no automatic undo: edit a transaction to change its category again.</p>
        </>
      ),
      onSubmit: () => { void apply(); },
    });
  }

  const draftCat = expenseCats.find((c) => c.name === draft.category);
  return (
    <>
      <Alert kind="inf" icon="info" style={{ marginBottom: 12 }}>
        Rules look for text in a transaction’s note (not case-sensitive) and move matching <b>expenses currently in {UNCATEGORIZED}</b> to a category you choose. The first matching rule wins.
        Nothing runs on its own: you preview the result and confirm first. Applying needs the database function from migration 20261216000000; if it is missing you will see a clear message and nothing is changed.
      </Alert>
      {missingFn && <Alert kind="er" icon="alert" role="alert" style={{ marginBottom: 12 }}>Bulk recategorize is not set up in the database yet. Writes are blocked until the owner applies migration 20261216000000. Nothing was changed by this tool.</Alert>}

      <div className="cols">
        <Widget title="Rules" sub={`${rules.length} of ${RULES_MAX}`}>
          <div className="list">
            {rules.map((r, i) => (
              <div className="li" key={r.id}>
                <div className="grow"><b>“{r.text}”</b> → {r.category}{r.subcategory ? ` › ${r.subcategory}` : ""}</div>
                <button type="button" className="ibtn" disabled={i === 0 || busy} aria-label={`Move rule ${r.text} up`} onClick={() => { const n = [...rules]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; void saveRules(n); }}><Icon name="up" size={16} /></button>
                <button type="button" className="ibtn" disabled={i === rules.length - 1 || busy} aria-label={`Move rule ${r.text} down`} onClick={() => { const n = [...rules]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; void saveRules(n); }}><Icon name="down" size={16} /></button>
                <button type="button" className="ibtn" disabled={busy} aria-label={`Delete rule ${r.text}`} onClick={() => { void saveRules(rules.filter((x) => x.id !== r.id)).then(() => { setPhase("idle"); setRows([]); }); }}><Icon name="trash" size={16} /></button>
              </div>
            ))}
            {!rules.length && <Empty>No rules yet. Add one below, for example “grab” → Transport.</Empty>}
          </div>
          <div className="fld" style={{ marginTop: 12 }}>
            <label htmlFor="cr_text">Note contains</label>
            <input id="cr_text" className="in" value={draft.text} maxLength={RULE_TEXT_MAX} placeholder="e.g. indomaret" onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
          </div>
          <div className="row2">
            <div className="fld"><label htmlFor="cr_cat">Move to category</label>
              <select id="cr_cat" className="in" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value, subcategory: "" })}>
                <option value="">Choose…</option>{expenseCats.map((c) => <option key={c.name}>{c.name}</option>)}
              </select></div>
            <div className="fld"><label htmlFor="cr_sub">Subcategory</label>
              <select id="cr_sub" className="in" value={draft.subcategory} disabled={!draftCat?.subcategories.length} onChange={(e) => setDraft({ ...draft, subcategory: e.target.value })}>
                <option value="">— None —</option>{draftCat?.subcategories.map((s) => <option key={s}>{s}</option>)}
              </select></div>
          </div>
          {draftErr && <p className="sub" role="alert" style={{ color: "var(--er)" }}>{draftErr}</p>}
          <button type="button" className="btn" disabled={busy} onClick={() => void addRule()}><Icon name="plus" size={15} /> Add rule</button>
          <p className="sub" style={{ marginTop: 8 }}>Rules are saved to your account settings and kept between visits.</p>
        </Widget>

        <Widget title="Preview and apply" sub={`Only expenses in ${UNCATEGORIZED}`}>
          <button type="button" className="btn pri" disabled={busy || !rules.length} onClick={() => void load()}>
            {phase === "loading" ? "Loading…" : phase === "ready" || phase === "done" || phase === "error" ? "Reload and preview again" : "Load and preview"}
          </button>
          {!rules.length && <p className="sub" style={{ marginTop: 8 }}>Add at least one rule first.</p>}
          {progress && <p className="sub" role="status" aria-live="polite" style={{ marginTop: 8 }}>{progress}</p>}
          {phase === "error" && <Alert kind="er" icon="alert" role="alert" style={{ marginTop: 10 }}><b>Stopped.</b> {err}{result ? ` ${result.moved} of ${result.planned} planned transactions were moved before the failure; the rest were not changed.` : " Nothing was changed."}</Alert>}
          {phase === "done" && result && <Alert kind="ok" icon="check" role="status" style={{ marginTop: 10 }}>Done: {result.moved} of {result.planned} planned transactions moved. {result.moved < result.planned ? "The difference was already moved or changed elsewhere." : ""} Reload and preview again to see what is left.</Alert>}
          {(phase === "ready" || phase === "applying") && (
            <div style={{ marginTop: 12 }}>
              <div className="stats" style={{ marginBottom: 10 }}>
                <Stat label={`In ${UNCATEGORIZED}`} value={String(preview.considered)} />
                <Stat label="Matched by rules" value={String(preview.totalMatched)} />
                <Stat label="No match" value={String(preview.unmatched)} />
              </div>
              {preview.groups.map((g) => (
                <div key={g.rule.id} style={{ marginBottom: 10 }}>
                  <b>{g.matches.length}</b> × “{g.rule.text}” → {g.rule.category}{g.rule.subcategory ? ` › ${g.rule.subcategory}` : ""}
                  <ul className="sub" style={{ margin: "4px 0 0 18px" }}>
                    {g.matches.slice(0, 5).map((t) => <li key={t.id}>{fmt(t.date)} · {rp(t.amount)} · {t.note || "(no note)"}</li>)}
                    {g.matches.length > 5 && <li>…and {g.matches.length - 5} more</li>}
                  </ul>
                </div>
              ))}
              {!preview.totalMatched && <Empty>No transaction matches your rules. Nothing to apply.</Empty>}
              {preview.totalMatched > 0 && (
                <button type="button" className="btn pri" disabled={phase === "applying" || missingFn} onClick={confirmApply}>
                  {phase === "applying" ? "Applying…" : `Review and apply (${preview.totalMatched})`}
                </button>
              )}
            </div>
          )}
        </Widget>
      </div>
    </>
  );
}
