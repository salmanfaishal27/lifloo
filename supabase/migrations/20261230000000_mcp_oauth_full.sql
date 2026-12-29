-- MCP langkah 3 (koreksi penuh, hapus, batal). Terapkan SETELAH 20261226000000. Aman dijalankan ulang.
-- Bila 20261225 atau 20261226 dijalankan ulang, jalankan berkas ini lagi. Kembali ke batas lama: docs/MCP.md.
--
-- Token OAuth (klaim `client_id`) sekarang juga boleh, SATU CATATAN per perintah:
--   * mengarsipkan (= tombol Delete/Archive aplikasi) pada tabel yang mendaftarkan `archived_at` di bawah;
--   * memulihkan akun dan habit (tombol Reactivate) serta tagihan (dipakai pay_bill);
--   * mengubah nominal, tanggal, akun dan jenis transaksi, serta saldo awal akun;
--   * menghapus check-in habit (satu-satunya DELETE permanen, sama seperti aplikasi).
-- Tetap tertutup: profil, persetujuan & privasi, Notion, allowlist, backup, capture, DELETE di tabel lain.
-- Penegakan ada di database karena token juga bisa memanggil Data API langsung. Sesi web tidak terpengaruh.

create or replace function public.mcp_oauth_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_was boolean := tg_op = 'UPDATE' and to_jsonb(old) ->> 'archived_at' is not null;
  v_now boolean := to_jsonb(new) ->> 'archived_at' is not null;
begin
  if (auth.jwt() ->> 'client_id') is null then return new; end if;

  -- Pengaturan: hanya kunci tampilan/aturan; prefs (persetujuan AI), Notion, dsb. tertutup.
  if tg_table_name = 'app_settings'
     and (to_jsonb(new) ->> 'key') not in ('top3', 'links', 'focusRefs', 'categoryRules', 'financeHealth') then
    raise exception 'This setting cannot be changed by a connected app.' using errcode = '42501';
  end if;

  if v_now and not v_was then
    if tg_op = 'INSERT' or 'archived_at' <> all (tg_argv) then
      raise exception 'A connected app cannot archive records.' using errcode = '42501';
    end if;
    -- Aturan aplikasi (finance.ts categories.remove), ditegakkan juga untuk panggilan Data API langsung.
    if tg_table_name = 'categories' and (
         exists (select 1 from public.transactions x where x.category_id = new.id and x.archived_at is null)
      or exists (select 1 from public.bills x where x.category_id = new.id and x.archived_at is null)
      or exists (select 1 from public.budgets x where x.category_id = new.id and x.archived_at is null)) then
      raise exception 'A category in use cannot be archived by a connected app.' using errcode = '42501';
    end if;
  elsif v_was and not v_now and tg_table_name not in ('accounts', 'habits', 'bills') then
    raise exception 'A connected app cannot restore this record.' using errcode = '42501';
  end if;

  -- `search` = kolom terhitung (belum terisi pada trigger BEFORE).
  if tg_op = 'UPDATE' and exists (
    select 1 from jsonb_each(to_jsonb(new)) n
    where n.value is distinct from to_jsonb(old) -> n.key
      and n.key <> all (tg_argv) and n.key not in ('updated_at', 'search')
  ) then
    raise exception 'A connected app cannot change that field.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.mcp_oauth_guard() from public, anon, authenticated;

-- Satu catatan per perintah: `PATCH`/`DELETE` Data API tanpa filter tidak bisa mengenai seluruh tabel.
-- Satu catatan = satu transfer (dua sisi) atau satu kategori beserta subkategorinya.
-- Pengecualian: kategori, catatan dan tautan utang boleh diubah untuk maks. 200 transaksi sekaligus (fitur kelompokkan/tautkan).
create or replace function public.mcp_oauth_bulk_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  c_soft constant text[] := array['category_id', 'note', 'debt_id', 'updated_at', 'search'];
  v_rows int;
  v_records int;
begin
  if (auth.jwt() ->> 'client_id') is null then return null; end if;
  if tg_op = 'DELETE' then
    select count(*), count(*) into v_rows, v_records from old_rows;
  elsif tg_table_name = 'transactions' then
    select count(*), count(distinct coalesce(n.j ->> 'transfer_group_id', n.j ->> 'id')) filter (where n.j - c_soft is distinct from o.j - c_soft)
      into v_rows, v_records
      from (select to_jsonb(r) j from new_rows r) n
      left join (select to_jsonb(r) j from old_rows r) o on o.j ->> 'id' = n.j ->> 'id';
  elsif tg_table_name = 'categories' then
    select 1, count(distinct coalesce(to_jsonb(r) ->> 'parent_id', to_jsonb(r) ->> 'id')) into v_rows, v_records from new_rows r;
  else
    select count(*), count(*) into v_rows, v_records from new_rows;
  end if;
  if v_records > 1 or v_rows > 200 then
    raise exception 'A connected app can change only one record at a time.' using errcode = '42501';
  end if;
  return null;
end $$;
revoke execute on function public.mcp_oauth_bulk_guard() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in select * from (values
    -- tabel, kolom yang boleh di-UPDATE
    ('accounts',        'name,type,purpose,sort_order,opening_balance,archived_at'),
    ('categories',      'is_essential,is_fixed,is_debt,archived_at'),
    ('transactions',    'category_id,note,debt_id,amount,tx_date,account_id,type,archived_at'),
    ('budgets',         'amount'),
    ('bills',           'name,amount,due_date,frequency,is_subscription,category_id,paid,paid_on,archived_at'),
    ('debts',           'name,principal,installment_amount,installment_count,due_day,start_date,status,archived_at'),
    ('savings_goals',   'name,target_amount,target_date,account_id,archived_at'),
    ('tasks',           'title,description,status,priority,area,start_date,due_date,goal_id,completed_at,recur_freq,recur_interval,recur_days,recur_until,archived_at'),
    ('task_subtasks',   'title,done,sort_order,archived_at'),
    ('inbox_items',     'title,done,processed_task_id,archived_at'),
    ('agenda_items',    'item_date,item_time,title,done,archived_at'),
    ('habits',          'name,target,days,kind,goal_id,archived_at'),
    ('habit_checkins',  ''),
    ('goals',           'name,description,category,status,due_date,method,target_value,current_value,unit,linked_account_id,archived_at'),
    ('milestones',      'title,due_date,done_at,sort_order,archived_at'),
    ('goal_logs',       ''),
    ('journal_entries', 'entry_date,title,body,mood,tags,archived_at'),
    ('assets',          'name,bought_on,price,warranty_until,next_service_date,next_service_title,estimated_value,archived_at'),
    ('health_logs',     'value'),
    ('app_settings',    'value')
  ) as v(t, cols) loop
    execute format('drop trigger if exists zz_mcp_oauth_guard on public.%I', r.t);
    -- "zz_": berjalan setelah trigger validasi lain, memeriksa nilai akhir.
    execute format('create trigger zz_mcp_oauth_guard before insert or update on public.%I for each row execute function public.mcp_oauth_guard(%s)',
      r.t, (select coalesce(string_agg(quote_literal(c), ','), '') from unnest(string_to_array(r.cols, ',')) c));
    execute format('drop trigger if exists zz_mcp_oauth_bulk on public.%I', r.t);
    execute format('create trigger zz_mcp_oauth_bulk after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function public.mcp_oauth_bulk_guard()', r.t);
  end loop;
end $$;

drop trigger if exists zz_mcp_oauth_bulk_delete on public.habit_checkins;
create trigger zz_mcp_oauth_bulk_delete after delete on public.habit_checkins
  referencing old table as old_rows for each statement execute function public.mcp_oauth_bulk_guard();
drop policy if exists oauth_ro_delete on public.habit_checkins;
