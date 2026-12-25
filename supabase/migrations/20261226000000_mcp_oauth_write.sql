-- MCP langkah 2 (tool tulis). Terapkan SETELAH 20261225000000. Aman dijalankan ulang.
-- Bila 20261225 dijalankan ulang, jalankan berkas ini lagi (20261225 memasang kembali blokir tulis).
--
-- Token OAuth (klaim `client_id`) sekarang boleh, HANYA pada tabel di bawah:
--   INSERT baris baru, dan UPDATE kolom yang terdaftar saja.
-- Tetap ditolak: semua DELETE (kebijakan oauth_ro_delete), mengarsipkan, mengubah nominal/tanggal/akun
-- transaksi, saldo awal akun, serta tabel lain (profil, backup, capture, dsb.).
-- Penegakan ada di database karena token juga bisa memanggil Data API langsung. Sesi web tidak terpengaruh.

create or replace function public.mcp_oauth_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (auth.jwt() ->> 'client_id') is null then return new; end if;

  -- Pengaturan: hanya kunci tampilan/aturan; prefs (persetujuan AI), Notion, dsb. tertutup.
  if tg_table_name = 'app_settings'
     and (to_jsonb(new) ->> 'key') not in ('top3', 'links', 'focusRefs', 'categoryRules', 'financeHealth') then
    raise exception 'This setting cannot be changed by a connected app.' using errcode = '42501';
  end if;

  if to_jsonb(new) ->> 'archived_at' is not null
     and (tg_op = 'INSERT' or to_jsonb(old) ->> 'archived_at' is null) then
    raise exception 'A connected app cannot archive records.' using errcode = '42501';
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

do $$
declare
  r record;
begin
  for r in select * from (values
    -- tabel, kolom yang boleh di-UPDATE
    ('accounts',        'name,type,purpose,sort_order'),
    ('categories',      'is_essential,is_fixed,is_debt'),
    ('transactions',    'category_id,note,debt_id'),
    ('budgets',         'amount'),
    -- archived_at: pay_bill menghidupkan kembali tagihan penerus (mengarsipkan tetap ditolak di atas).
    ('bills',           'name,amount,due_date,frequency,is_subscription,category_id,paid,paid_on,archived_at'),
    ('debts',           'name,principal,installment_amount,installment_count,due_day,start_date,status'),
    ('savings_goals',   'name,target_amount,target_date,account_id'),
    ('tasks',           'title,description,status,priority,area,start_date,due_date,goal_id,completed_at,recur_freq,recur_interval,recur_days,recur_until'),
    ('task_subtasks',   'title,done,sort_order'),
    ('inbox_items',     'title,done,processed_task_id'),
    ('agenda_items',    'item_date,item_time,title,done'),
    ('habits',          'name,target,days,kind,goal_id'),
    ('habit_checkins',  ''),
    ('goals',           'name,description,category,status,due_date,method,target_value,current_value,unit,linked_account_id'),
    ('milestones',      'title,due_date,done_at,sort_order'),
    ('goal_logs',       ''),
    ('journal_entries', 'entry_date,title,body,mood,tags'),
    ('assets',          'name,bought_on,price,warranty_until,next_service_date,next_service_title,estimated_value'),
    ('health_logs',     'value'),
    ('app_settings',    'value')
  ) as v(t, cols) loop
    execute format('drop trigger if exists zz_mcp_oauth_guard on public.%I', r.t);
    -- "zz_": berjalan setelah trigger validasi lain, memeriksa nilai akhir.
    execute format('create trigger zz_mcp_oauth_guard before insert or update on public.%I for each row execute function public.mcp_oauth_guard(%s)',
      r.t, (select coalesce(string_agg(quote_literal(c), ','), '') from unnest(string_to_array(r.cols, ',')) c));
    execute format('drop policy if exists oauth_ro_insert on public.%I', r.t);
    execute format('drop policy if exists oauth_ro_update on public.%I', r.t);
  end loop;
end $$;
