/**
 * Membangkitkan supabase/seed.sql dari data mockup (lib/adapters/memory/seed.ts).
 * Jalankan dari akar repo:  npx tsx supabase/tools/generate-seed.ts > supabase/seed.sql   (PowerShell: tambahkan  | Set-Content -Encoding utf8 supabase/seed.sql  bila `>` menghasilkan UTF-16)
 * (tsx tidak perlu dipasang permanen; npx mengunduhnya sementara.)
 * CATATAN: seed.sql yang di-commit dibangkitkan dari data mockup berbahasa Inggris (enum UI Inggris; habit kind `bangun`/`kurangi` dan goal method `nilai` tetap Indonesia). Bila data/enum
 * mockup berubah (mis. diterjemahkan), sesuaikan peta acctType/freq/goalStatus di bawah, bangkitkan ulang, dan jalankan tests/run-pglite.mjs.
 */
import { createSeed } from "../../lib/adapters/memory/seed";
import { addDays } from "../../lib/domain/time";

const s = createSeed();
const TODAY = "2026-12-12";
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const n = (v: number | undefined | null) => (v === undefined || v === null ? "null" : String(v));
const d = (v: string | undefined) => (v ? `${q(v)}::date` : "null");
const ts = (date: string, time = "00:00") => `${q(`${date} ${time}:00+07`)}::timestamptz`;
const id = (key: string) => `pg_temp.sid(${q(key)})`;
const O = "(select id from _seed_owner)";
const out: string[] = [];
const emit = (table: string, cols: string, rows: string[]) => {
  if (rows.length) out.push(`insert into public.${table} (owner_id, ${cols}) values\n${rows.map((r) => `  (${O}, ${r})`).join(",\n")};\n`);
};

const acctType: Record<string, string> = { Bank: "bank", Cash: "cash", "E-wallet": "ewallet", Savings: "savings", Investment: "investment" };
const freq: Record<string, string> = { "One-time": "once", Monthly: "monthly", Quarterly: "quarterly", Yearly: "yearly" };
const goalStatus: Record<string, string> = { Active: "active", Paused: "paused", Planned: "planned", Done: "done", Cancelled: "cancelled" };
const catId = (name: string, sub?: string) => id(sub ? `cat:${name}/${sub}` : `cat:${name}`);

out.push(`-- ============================================================================
-- LIFLOO — DATA CONTOH untuk proyek UJI saja.  >>> JANGAN JALANKAN DI PRODUKSI <<<
-- Dibangkitkan oleh supabase/tools/generate-seed.ts dari lib/adapters/memory/seed.ts. Jangan sunting manual.
-- Prasyarat: (1) tepat SATU pengguna sudah ada di auth.users (login Google sekali di proyek uji);
--            (2) sesi ini diberi tanda uji:  set lifloo.env = 'test';   (di editor SQL, jalankan bersama berkas ini)
-- Tugas/proyek/inbox/catatan Knowledge TIDAK ada di sini (hidup di Notion).
-- ============================================================================
do $$ begin
  if coalesce(current_setting('lifloo.env', true), '') <> 'test' then
    raise exception 'seed.sql hanya untuk proyek UJI. Jalankan  set lifloo.env = ''test'';  lebih dulu bila yakin.';
  end if;
  if (select count(*) from auth.users) <> 1 then
    raise exception 'Butuh tepat satu pengguna di auth.users (pemilik uji).';
  end if;
end $$;

create temp table _seed_owner as select id from auth.users limit 1;
create function pg_temp.sid(k text) returns uuid language sql immutable as $f$ select md5('lifloo-seed:' || k)::uuid $f$;
`);

emit("accounts", "id, name, type, purpose, opening_balance, opening_date, sort_order, archived_at",
  s.accounts.map((a, i) => `${id(a.id)}, ${q(a.name)}, ${q(acctType[a.type])}, ${q(a.purpose)}, ${a.openingBalance}, '2026-01-01', ${i}, ${a.archived ? "now()" : "null"}`));

const cats: string[] = [];
s.categories.forEach((c, i) => {
  cats.push(`${catId(c.name)}, ${q(c.name)}, ${q(c.kind)}, null, ${i}, ${c.essential}, ${c.fixed}, ${c.debt}`);
});
emit("categories", "id, name, kind, parent_id, sort_order, is_essential, is_fixed, is_debt", cats);
const subs: string[] = [];
s.categories.forEach((c) => c.subcategories.forEach((sc, j) => subs.push(`${catId(c.name, sc)}, ${q(sc)}, ${q(c.kind)}, ${catId(c.name)}, ${j}`)));
emit("categories", "id, name, kind, parent_id, sort_order", subs);

emit("budgets", "period, category_id, amount", s.budgets.map((b) => `${q(b.month + "-01")}::date, ${catId(b.category)}, ${b.amount}`));

const txRows: string[] = [];
for (const t of s.transactions) {
  if (t.kind === "transfer") {
    const g = id(`tg:${t.id}`);
    txRows.push(`${id(t.id + ":out")}, ${d(t.date)}, 'transfer', ${id(t.accountId)}, null, ${t.amount}, ${g}, 'out', ${q(t.note)}`);
    txRows.push(`${id(t.id + ":in")}, ${d(t.date)}, 'transfer', ${id(t.toAccountId!)}, null, ${t.amount}, ${g}, 'in', ${q(t.note)}`);
  } else {
    txRows.push(`${id(t.id)}, ${d(t.date)}, ${q(t.kind)}, ${id(t.accountId)}, ${catId(t.category, t.subcategory || undefined)}, ${t.amount}, null, null, ${q(t.note)}`);
  }
}
emit("transactions", "id, tx_date, type, account_id, category_id, amount, transfer_group_id, transfer_direction, note", txRows);

emit("bills", "id, name, amount, due_date, frequency, is_subscription, paid, paid_on, category_id",
  s.bills.map((b) => `${id(b.id)}, ${q(b.name)}, ${b.amount}, ${d(b.dueDate)}, ${q(freq[b.frequency])}, ${!!b.subscription}, ${b.paid}, ${b.paid ? d(b.paidOn) : "null"}, ${b.category ? catId(b.category) : "null"}`));

emit("habits", "id, name, target, days, kind",
  s.habits.map((h) => `${id(h.id)}, ${q(h.name)}, ${q(h.target)}, array[${h.days.join(",")}]::smallint[], ${q(h.kind === "bangun" ? "build" : "reduce")}`));
emit("habit_checkins", "habit_id, checkin_date, note, checked_at",
  s.checkins.map((c) => `${id(c.habitId)}, ${d(c.date)}, ${q(c.note)}, ${ts(c.date, c.time)}`));

emit("goals", "id, name, description, category, status, due_date, method, target_value, current_value, unit, linked_account_id",
  s.goals.map((g) => `${id(g.id)}, ${q(g.name)}, ${q(g.description)}, ${q(g.category)}, ${q(goalStatus[g.status])}, ${d(g.dueDate)}, ${q(g.method === "nilai" ? "value" : "milestone")}, ${n(g.target)}, ${n(g.current)}, ${q(g.unit ?? "")}, ${g.linkedAccountId ? id(g.linkedAccountId) : "null"}`));
emit("milestones", "id, goal_id, title, due_date, done_at, sort_order",
  s.goals.flatMap((g) => g.milestones.map((m, i) => `${id(m.id)}, ${id(g.id)}, ${q(m.title)}, ${d(m.dueDate)}, ${m.done ? ts(m.doneOn ?? m.dueDate) : "null"}, ${i}`)));
emit("goal_logs", "goal_id, log_date, text", s.goals.flatMap((g) => g.log.map(([date, text]) => `${id(g.id)}, ${d(date)}, ${q(text)}`)));
// Tautan ke halaman Notion (ID palsu deterministik; tugas k3 -> goal g2). Di proyek nyata diisi dari ID halaman Notion.
emit("goal_task_links", "goal_id, notion_page_id",
  s.tasks.filter((t) => t.goalId).map((t) => `${id(t.goalId!)}, md5('lifloo-seed:notion:${t.id}')`));

emit("journal_entries", "id, entry_date, title, body, mood, tags",
  s.journal.map((j) => `${id(j.id)}, ${d(j.date)}, ${q(j.title)}, ${q(j.text)}, ${j.mood}, array[${j.tags.map(q).join(",")}]::text[]`));

emit("assets", "id, name, bought_on, price, warranty_until, next_service_date, next_service_title, estimated_value",
  s.assets.map((a) => `${id(a.id)}, ${q(a.name)}, ${d(a.boughtOn)}, ${n(a.price)}, ${d(a.warrantyUntil)}, ${d(a.nextServiceDate)}, ${q(a.nextServiceTitle)}, ${n(a.estimatedValue)}`));

const hl: string[] = [];
s.health.weight.forEach(([date, v]) => hl.push(`'weight', ${d(date)}, ${v}, 'kg', ''`));
s.health.sleep.forEach((v, i) => hl.push(`'sleep', ${d(addDays(TODAY, i - (s.health.sleep.length - 1)))}, ${v}, 'jam', ''`));
hl.push(`'water', ${d(TODAY)}, ${s.health.water}, 'liter', ''`);
s.health.exercise.forEach(([date, label, v, unit]) => hl.push(`'exercise', ${d(date)}, ${v}, ${q(unit)}, ${q(label)}`));
emit("health_logs", "kind, log_date, value, unit, label", hl);

emit("agenda_items", "item_date, item_time, title, done",
  s.agenda.map((a) => `${d(a.date)}, ${q(a.time)}::time, ${q(a.title)}, ${a.done}`));

const w = s.workspace;
const prefs = { ...w.prefs, backupSchedule: "mingguan" };
const settings: [string, unknown][] = [["prefs", prefs], ["widgets", w.widgets], ["top3", w.top3], ["focusRefs", w.focusRefs], ["links", w.links], ["financeHealth", w.financeHealth]];
emit("app_settings", "key, value", settings.map(([k, v]) => `${q(k)}, ${q(JSON.stringify(v))}::jsonb`));

out.push("drop table _seed_owner;");
process.stdout.write(out.join("\n") + "\n");
