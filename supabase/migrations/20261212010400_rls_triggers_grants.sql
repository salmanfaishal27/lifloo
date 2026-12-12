-- LIFLOO migrasi 5/5 — RLS owner-only di SEMUA tabel, pemicu updated_at, hak akses.
-- Aman dijalankan ulang.

do $$
declare t text;
begin
  foreach t in array array[
    'accounts','categories','bills','debts','savings_goals','transactions','budgets',
    'habits','habit_checkins','goals','milestones','goal_logs','goal_task_links','journal_entries',
    'assets','health_logs','agenda_items','app_settings','backup_runs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t || '_owner', t);
    execute format('drop trigger if exists %I on public.%I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
                   t || '_set_updated_at', t);
    -- anon tidak boleh menyentuh apa pun; pengguna login: baca/tulis (hapus diatur di bawah).
    execute format('revoke all on public.%I from public, anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;

  -- Tabel yang barisnya sah dihapus (bukan arsip): check-in dibatalkan, tautan dilepas, pengaturan direset.
  foreach t in array array['habit_checkins','goal_task_links','app_settings'] loop
    execute format('grant delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Pemilik tidak boleh memindahkan baris ke owner lain / mengubah owner_id.
create or replace function public.forbid_owner_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id tidak boleh diubah.' using errcode = '42501';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array[
    'accounts','categories','bills','debts','savings_goals','transactions','budgets',
    'habits','habit_checkins','goals','milestones','goal_logs','goal_task_links','journal_entries',
    'assets','health_logs','agenda_items','app_settings','backup_runs'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_forbid_owner_change', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.forbid_owner_change()',
                   t || '_forbid_owner_change', t);
  end loop;
end $$;

-- View: hanya pengguna login (security_invoker -> RLS tabel dasar tetap berlaku).
revoke all on public.v_account_balances, public.v_monthly_cashflow, public.v_budget_realization,
  public.v_debt_progress, public.v_savings_progress from public, anon;
grant select on public.v_account_balances, public.v_monthly_cashflow, public.v_budget_realization,
  public.v_debt_progress, public.v_savings_progress to authenticated;

-- Tabel baru di masa depan tidak otomatis terbuka untuk anon.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon;

-- Job backup memakai kunci secret (peran service_role): beri hak penuh bila peran itu ada (Supabase: ada).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant all on all tables in schema public to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
