-- LIFLOO migrasi 13 — Activities (tugas, subtugas, inbox) + RPC tugas berulang + pembayaran/pembatalan tagihan + pengingat tagihan.
-- PHASE 3A/3B (disetujui pemilik; unpay_bill ditambah di 3B): belum diterapkan ke production. Penjelasan lengkap: docs/PHASE3-SCHEMA.md.
-- Idempoten dan aditif: hanya tabel/fungsi/view BARU. TIDAK mengubah tabel, policy, trigger, atau kolom yang sudah ada.
-- Tidak ada DROP TABLE / TRUNCATE / DELETE. Hapus = archived_at (hak DELETE tidak diberikan).

-- ============================================================ 1. tasks (Activities)
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null default '' check (length(description) <= 4000),
  status text not null default 'not_started' check (status in ('not_started','in_progress','done')),
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  area text not null default '' check (length(area) <= 60),
  start_date date,
  due_date date,
  goal_id uuid,
  completed_at timestamptz,
  -- Berulang: sederhana. weekly + recur_days = hari tertentu (0 = Minggu ... 6 = Sabtu), hanya bila interval = 1.
  recur_freq text not null default 'none' check (recur_freq in ('none','daily','weekly','monthly')),
  recur_interval smallint not null default 1 check (recur_interval between 1 and 365),
  recur_days smallint[] check (recur_days is null or (cardinality(recur_days) between 1 and 7
                                and recur_days <@ array[0,1,2,3,4,5,6]::smallint[])),
  recur_until date,
  recur_source_id uuid,               -- tugas asal kejadian ini (diisi complete_task); unik => tepat satu penerus
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint tasks_id_owner_key unique (id, owner_id),
  constraint tasks_goal_owner_fk foreign key (goal_id, owner_id)
    references public.goals (id, owner_id) on delete restrict,
  constraint tasks_recur_source_owner_fk foreign key (recur_source_id, owner_id)
    references public.tasks (id, owner_id) on delete restrict,
  constraint tasks_done_consistent check ((status = 'done') = (completed_at is not null)),
  constraint tasks_dates_order check (start_date is null or due_date is null or start_date <= due_date),
  constraint tasks_recur_needs_due check (recur_freq = 'none' or due_date is not null),
  constraint tasks_recur_days_weekly check (recur_days is null or (recur_freq = 'weekly' and recur_interval = 1)),
  constraint tasks_recur_until_ok check (recur_until is null or (recur_freq <> 'none' and recur_until >= due_date))
);
create unique index if not exists tasks_recur_source_unique on public.tasks (recur_source_id) where recur_source_id is not null;
create index if not exists tasks_active_due on public.tasks (owner_id, due_date) where archived_at is null and status <> 'done';
create index if not exists tasks_status_updated on public.tasks (owner_id, status, updated_at desc) where archived_at is null;
create index if not exists tasks_goal on public.tasks (goal_id) where goal_id is not null;

-- completed_at selalu mengikuti status (klien tak perlu mengirimnya; CHECK di atas hanya jaring pengaman).
create or replace function public.tasks_sync_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'done' then
    new.completed_at := coalesce(new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_sync_status_trg on public.tasks;
create trigger tasks_sync_status_trg before insert or update on public.tasks
  for each row execute function public.tasks_sync_status();

-- ============================================================ 2. task_subtasks (satu tingkat, tabel terpisah)
create table if not exists public.task_subtasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  task_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 200),
  done boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint task_subtasks_task_owner_fk foreign key (task_id, owner_id)
    references public.tasks (id, owner_id) on delete restrict
);
create index if not exists task_subtasks_task on public.task_subtasks (task_id, sort_order) where archived_at is null;

-- ============================================================ 3. inbox_items
create table if not exists public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 300),
  done boolean not null default false,
  processed_task_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint inbox_processed_task_owner_fk foreign key (processed_task_id, owner_id)
    references public.tasks (id, owner_id) on delete restrict,
  constraint inbox_processed_implies_done check (processed_task_id is null or done)
);
create unique index if not exists inbox_processed_task_unique on public.inbox_items (processed_task_id) where processed_task_id is not null;
create index if not exists inbox_open on public.inbox_items (owner_id, created_at desc) where archived_at is null and not done;

-- ============================================================ 4. RLS, trigger, hak (pola profiles: tanpa delete)
do $$
declare t text;
begin
  foreach t in array array['tasks','task_subtasks','inbox_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select_owner', t);
    execute format('create policy %I on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t || '_select_owner', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_owner', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t || '_insert_owner', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_owner', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t || '_update_owner', t);
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
    execute format('drop trigger if exists %I on public.%I', t || '_forbid_owner_change', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.forbid_owner_change()', t || '_forbid_owner_change', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;
revoke execute on function public.tasks_sync_status() from public, anon;

-- ============================================================ 5. fungsi tanggal berikutnya (murni, tanpa akses tabel)
-- Tugas: kejadian berikutnya SELALU > tenggat lama DAN > p_floor (tanggal selesai) -> tak menumpuk bila telat.
create or replace function public.task_next_due(p_freq text, p_interval int, p_days smallint[], p_due date, p_floor date)
returns date language plpgsql immutable set search_path = '' as $$
declare v date; k int := 1; d date;
begin
  if p_due is null or p_freq is null or p_freq = 'none' then return null; end if;
  if p_freq = 'weekly' and p_days is not null then
    d := greatest(p_due, p_floor);
    for i in 1..7 loop
      v := d + i;
      if extract(dow from v)::smallint = any (p_days) then return v; end if;
    end loop;
    return null;
  end if;
  loop
    v := case p_freq
           when 'daily'   then p_due + (k * p_interval)
           when 'weekly'  then p_due + (7 * k * p_interval)
           when 'monthly' then (p_due + make_interval(months => k * p_interval))::date
         end;
    exit when v > p_due and v > p_floor;
    k := k + 1;
    if k > 5000 then return null; end if;
  end loop;
  return v;
end $$;

-- Tagihan: periode berikutnya = tenggat lama + satu langkah frekuensi (tanpa lompat; tagihan telat tetap tampak telat).
create or replace function public.bill_next_due(p_freq text, p_due date)
returns date language sql immutable set search_path = '' as $$
  select case p_freq
           when 'monthly'   then (p_due + interval '1 month')::date
           when 'quarterly' then (p_due + interval '3 months')::date
           when 'yearly'    then (p_due + interval '1 year')::date
         end
$$;
revoke execute on function public.task_next_due(text, int, smallint[], date, date) from public, anon;
grant execute on function public.task_next_due(text, int, smallint[], date, date) to authenticated;
revoke execute on function public.bill_next_due(text, date) from public, anon;
grant execute on function public.bill_next_due(text, date) to authenticated;

-- ============================================================ 6. complete_task(op_id, task_id)
-- Menandai selesai + (bila berulang) membuat kejadian berikutnya TEPAT SEKALI. Idempoten:
--   * kunci serialisasi = task_id; penerus unik per tugas asal (indeks unik recur_source_id);
--   * p_op_id dipakai sebagai id tugas penerus; ulangan (kunci sama ATAU beda) mengembalikan penerus yang sudah ada.
-- Hasil: {task_id, completed:true, next_task_id|null, created:bool}
create or replace function public.complete_task(p_op_id uuid, p_task_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_t public.tasks;
  v_next public.tasks;
  v_due date;
  v_floor date;
  v_shift int;
begin
  if p_op_id is null or p_task_id is null then raise exception 'Kunci idempotensi dan id tugas wajib.' using errcode = '22004'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_task_id::text, 0));

  select * into v_t from public.tasks where id = p_task_id;
  if not found then raise exception 'Tugas tidak ditemukan.' using errcode = '23503'; end if;
  if v_t.archived_at is not null then raise exception 'Tugas sudah diarsipkan.' using errcode = '55000'; end if;

  if v_t.status <> 'done' then
    update public.tasks set status = 'done' where id = v_t.id returning * into v_t;
  end if;

  select * into v_next from public.tasks where recur_source_id = v_t.id;
  if found then
    return jsonb_build_object('task_id', v_t.id, 'completed', true, 'next_task_id', v_next.id, 'created', false);
  end if;
  if v_t.recur_freq = 'none' then
    return jsonb_build_object('task_id', v_t.id, 'completed', true, 'next_task_id', null, 'created', false);
  end if;

  v_floor := (v_t.completed_at at time zone 'Asia/Jakarta')::date;
  v_due := public.task_next_due(v_t.recur_freq, v_t.recur_interval, v_t.recur_days, v_t.due_date, v_floor);
  if v_due is null or (v_t.recur_until is not null and v_due > v_t.recur_until) then
    return jsonb_build_object('task_id', v_t.id, 'completed', true, 'next_task_id', null, 'created', false);   -- seri berakhir
  end if;
  if exists (select 1 from public.tasks where id = p_op_id) then
    raise exception 'Kunci idempotensi sudah dipakai untuk baris lain.' using errcode = '23505';
  end if;

  v_shift := v_due - v_t.due_date;
  insert into public.tasks (id, title, description, status, priority, area, start_date, due_date, goal_id,
                            recur_freq, recur_interval, recur_days, recur_until, recur_source_id)
  values (p_op_id, v_t.title, v_t.description, 'not_started', v_t.priority, v_t.area,
          case when v_t.start_date is null then null else v_t.start_date + v_shift end,
          v_due, v_t.goal_id, v_t.recur_freq, v_t.recur_interval, v_t.recur_days, v_t.recur_until, v_t.id);
  insert into public.task_subtasks (task_id, title, done, sort_order)
  select p_op_id, s.title, false, s.sort_order from public.task_subtasks s
  where s.task_id = v_t.id and s.archived_at is null;
  return jsonb_build_object('task_id', v_t.id, 'completed', true, 'next_task_id', p_op_id, 'created', true);
end $$;
revoke execute on function public.complete_task(uuid, uuid) from public, anon;
grant execute on function public.complete_task(uuid, uuid) to authenticated;

-- ============================================================ 7. process_inbox_item(op_id, inbox_id, ...)
-- Mengubah catatan inbox menjadi tugas + menandai inbox selesai, atomik. Id tugas = p_op_id. Ulangan -> tugas yang sama.
create or replace function public.process_inbox_item(
  p_op_id uuid, p_inbox_id uuid, p_priority text default 'medium', p_due_date date default null, p_area text default ''
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_i public.inbox_items;
begin
  if p_op_id is null or p_inbox_id is null then raise exception 'Kunci idempotensi dan id inbox wajib.' using errcode = '22004'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_inbox_id::text, 0));
  select * into v_i from public.inbox_items where id = p_inbox_id;
  if not found then raise exception 'Catatan inbox tidak ditemukan.' using errcode = '23503'; end if;
  if v_i.processed_task_id is not null then
    return jsonb_build_object('inbox_id', v_i.id, 'task_id', v_i.processed_task_id, 'created', false);
  end if;
  if v_i.archived_at is not null then raise exception 'Catatan inbox sudah diarsipkan.' using errcode = '55000'; end if;
  if exists (select 1 from public.tasks where id = p_op_id) then
    raise exception 'Kunci idempotensi sudah dipakai untuk baris lain.' using errcode = '23505';
  end if;
  insert into public.tasks (id, title, priority, due_date, area)
  values (p_op_id, v_i.title, coalesce(p_priority, 'medium'), p_due_date, coalesce(p_area, ''));
  update public.inbox_items set done = true, processed_task_id = p_op_id where id = v_i.id;
  return jsonb_build_object('inbox_id', v_i.id, 'task_id', p_op_id, 'created', true);
end $$;
revoke execute on function public.process_inbox_item(uuid, uuid, text, date, text) from public, anon;
grant execute on function public.process_inbox_item(uuid, uuid, text, date, text) to authenticated;

-- ============================================================ 8. pay_bill(op_id, bill_id, account_id, paid_on)
-- Tagihan dibayar: (a) satu transaksi expense terhubung (transactions.bill_id), id transaksi = p_op_id;
-- (b) bills.paid/paid_on; (c) bila frequency <> 'once', tagihan periode berikutnya dengan id TURUNAN (md5 dari id tagihan)
-- + ON CONFLICT DO NOTHING -> tepat satu penerus walau dipanggil ulang, tanpa kolom baru di tabel bills.
-- Hasil: {bill_id, transaction_id, next_bill_id|null, created:bool}
create or replace function public.pay_bill(p_op_id uuid, p_bill_id uuid, p_account_id uuid, p_paid_on date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_b public.bills;
  v_tx public.transactions;
  v_next_id uuid;
  v_next_due date;
  v_paid_on date := coalesce(p_paid_on, public.jakarta_today());
begin
  if p_op_id is null or p_bill_id is null or p_account_id is null then
    raise exception 'Kunci idempotensi, tagihan, dan akun wajib.' using errcode = '22004';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_bill_id::text, 0));

  select * into v_b from public.bills where id = p_bill_id;
  if not found then raise exception 'Tagihan tidak ditemukan.' using errcode = '23503'; end if;
  v_next_id := md5('lifloo:bill-next:' || v_b.id::text)::uuid;

  select * into v_tx from public.transactions where id = p_op_id;
  if found then
    if v_tx.bill_id is distinct from p_bill_id or v_tx.account_id <> p_account_id then
      raise exception 'Kunci idempotensi sudah dipakai untuk transaksi lain.' using errcode = '23505';
    end if;
    if v_tx.archived_at is not null then
      raise exception 'Pembayaran dengan kunci ini sudah diarsipkan; gunakan kunci baru.' using errcode = '55000';
    end if;
    return jsonb_build_object('bill_id', v_b.id, 'transaction_id', v_tx.id, 'created', false,
      'next_bill_id', (select id from public.bills where id = v_next_id));
  end if;

  if v_b.archived_at is not null then raise exception 'Tagihan sudah diarsipkan.' using errcode = '55000'; end if;
  if v_b.paid then raise exception 'Tagihan ini sudah dibayar.' using errcode = '55000'; end if;
  if v_b.category_id is null then
    raise exception 'Tagihan harus punya kategori pengeluaran sebelum dibayar.' using errcode = '23514';
  end if;

  insert into public.transactions (id, tx_date, type, account_id, category_id, amount, note, bill_id)
  values (p_op_id, v_paid_on, 'expense', p_account_id, v_b.category_id, v_b.amount, left('Bill: ' || v_b.name, 500), v_b.id);
  update public.bills set paid = true, paid_on = v_paid_on where id = v_b.id;

  if v_b.frequency <> 'once' then
    v_next_due := public.bill_next_due(v_b.frequency, v_b.due_date);
    insert into public.bills (id, name, amount, due_date, frequency, is_subscription, paid, paid_on, category_id)
    values (v_next_id, v_b.name, v_b.amount, v_next_due, v_b.frequency, v_b.is_subscription, false, null, v_b.category_id)
    -- Pembayaran ulang setelah unpay_bill: penerus yang diarsipkan unpay dipulihkan (id turunan sama => tetap satu penerus).
    on conflict (id) do update set archived_at = null, name = excluded.name, amount = excluded.amount, due_date = excluded.due_date,
      frequency = excluded.frequency, is_subscription = excluded.is_subscription, category_id = excluded.category_id
      where public.bills.archived_at is not null and not public.bills.paid;
  else
    v_next_id := null;
  end if;
  return jsonb_build_object('bill_id', v_b.id, 'transaction_id', p_op_id, 'created', true, 'next_bill_id', v_next_id);
end $$;
revoke execute on function public.pay_bill(uuid, uuid, uuid, date) from public, anon;
grant execute on function public.pay_bill(uuid, uuid, uuid, date) to authenticated;

-- ============================================================ 8b. unpay_bill(op_id, bill_id)
-- Membatalkan pembayaran: (a) mengarsipkan transaksi pembayaran terhubung (transactions.bill_id; saldo kembali),
-- (b) bills.paid=false, paid_on=null, (c) menangani tagihan periode berikutnya yang dibuat otomatis oleh pay_bill:
--   * belum dibayar, tak punya transaksi aktif, dan masih sama dengan yang akan dibuat pay_bill (nama, nominal, frekuensi,
--     langganan, kategori, tenggat) -> DIARSIPKAN (pay_bill berikutnya memulihkannya; tetap satu penerus);
--   * sudah dibayar / punya transaksi / sudah diubah pemilik -> DITOLAK dengan SQLSTATE 55006 dan TIDAK ada efek apa pun
--     (batalkan dulu pembayaran periode itu atau rapikan manual).
--   * sudah diarsipkan (mis. dihapus pemilik) -> dibiarkan.
-- Atomik (satu fungsi = satu transaksi) dan aman diulang: tagihan yang sudah belum-dibayar -> {undone:false}, tanpa efek.
-- Catatan: p_op_id wajib (simetri dengan RPC lain, dicatat klien); idempotensi berbasis keadaan tagihan, bukan penyimpanan kunci.
-- Hasil: {bill_id, transaction_id|null, undone:bool, next_bill_id|null, next_archived:bool}
create or replace function public.unpay_bill(p_op_id uuid, p_bill_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_b public.bills;
  v_n public.bills;
  v_next_id uuid;
  v_tx_id uuid;
  v_next_archived boolean := false;
begin
  if p_op_id is null or p_bill_id is null then
    raise exception 'Kunci idempotensi dan tagihan wajib.' using errcode = '22004';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_bill_id::text, 0));

  select * into v_b from public.bills where id = p_bill_id;
  if not found then raise exception 'Tagihan tidak ditemukan.' using errcode = '23503'; end if;
  if v_b.archived_at is not null then raise exception 'Tagihan sudah diarsipkan.' using errcode = '55000'; end if;
  if not v_b.paid then
    return jsonb_build_object('bill_id', v_b.id, 'transaction_id', null, 'undone', false, 'next_bill_id', null, 'next_archived', false);
  end if;

  if v_b.frequency <> 'once' then
    v_next_id := md5('lifloo:bill-next:' || v_b.id::text)::uuid;
    select * into v_n from public.bills where id = v_next_id;
    if found and v_n.archived_at is null then
      if v_n.paid
         or exists (select 1 from public.transactions t where t.bill_id = v_n.id and t.archived_at is null)
         or v_n.name is distinct from v_b.name or v_n.amount <> v_b.amount or v_n.frequency <> v_b.frequency
         or v_n.is_subscription <> v_b.is_subscription or v_n.category_id is distinct from v_b.category_id
         or v_n.due_date is distinct from public.bill_next_due(v_b.frequency, v_b.due_date) then
        raise exception 'Tagihan periode berikutnya sudah dibayar atau diubah; batalkan/rapikan dulu.' using errcode = '55006';
      end if;
      update public.bills set archived_at = now() where id = v_n.id;
      v_next_archived := true;
    end if;
  end if;

  select t.id into v_tx_id from public.transactions t
   where t.bill_id = v_b.id and t.archived_at is null order by t.created_at desc, t.id limit 1;
  update public.transactions set archived_at = now() where bill_id = v_b.id and archived_at is null;
  update public.bills set paid = false, paid_on = null where id = v_b.id;
  return jsonb_build_object('bill_id', v_b.id, 'transaction_id', v_tx_id, 'undone', true,
    'next_bill_id', case when v_next_archived then v_next_id end, 'next_archived', v_next_archived);
end $$;
revoke execute on function public.unpay_bill(uuid, uuid) from public, anon;
grant execute on function public.unpay_bill(uuid, uuid) to authenticated;

-- ============================================================ 9. pengingat tagihan (data saja; notifikasi nyata ditunda)
-- state: overdue (lewat tenggat) | today | soon (1-7 hari) | upcoming. days_until negatif = telat.
create or replace view public.v_bill_reminders with (security_invoker = true) as
select b.id as bill_id, b.owner_id, b.name, b.amount, b.due_date, b.frequency, b.is_subscription,
  (b.due_date - public.jakarta_today()) as days_until,
  case when b.due_date < public.jakarta_today() then 'overdue'
       when b.due_date = public.jakarta_today() then 'today'
       when b.due_date <= public.jakarta_today() + 7 then 'soon'
       else 'upcoming' end as state
from public.bills b
where b.archived_at is null and not b.paid;
revoke all on public.v_bill_reminders from public, anon;
grant select on public.v_bill_reminders to authenticated;

-- ============================================================ 10. job backup (service_role) — sama seperti migrasi sebelumnya
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.tasks, public.task_subtasks, public.inbox_items to service_role;
    grant select, insert on public.profiles to service_role;   -- backup/restore profil (migrasi 12 tak memberi hak eksplisit)
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
