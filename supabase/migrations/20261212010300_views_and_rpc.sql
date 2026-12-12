-- LIFLOO migrasi 4/5 — VIEW (security_invoker: tunduk RLS pemanggil) dan fungsi RPC.

-- Saldo akun = saldo awal + pemasukan - pengeluaran +/- transfer (FR-FIN-007).
-- Transfer memengaruhi saldo akun tetapi BUKAN pemasukan/pengeluaran (lihat v_monthly_cashflow).
create or replace view public.v_account_balances with (security_invoker = true) as
select a.id as account_id, a.owner_id, a.name, a.type, a.archived_at,
  (a.opening_balance + coalesce(sum(case
      when t.type = 'income' then t.amount
      when t.type = 'expense' then -t.amount
      when t.type = 'transfer' and t.transfer_direction = 'in'  then t.amount
      when t.type = 'transfer' and t.transfer_direction = 'out' then -t.amount
    end), 0))::bigint as balance
from public.accounts a
left join public.transactions t on t.account_id = a.id and t.archived_at is null
group by a.id;

-- Arus kas bulanan (FR-FIN-012): hanya income/expense; transfer dikecualikan.
create or replace view public.v_monthly_cashflow with (security_invoker = true) as
select t.owner_id, date_trunc('month', t.tx_date)::date as period,
  coalesce(sum(t.amount) filter (where t.type = 'income'), 0)::bigint as income,
  coalesce(sum(t.amount) filter (where t.type = 'expense'), 0)::bigint as expense,
  (coalesce(sum(t.amount) filter (where t.type = 'income'), 0)
   - coalesce(sum(t.amount) filter (where t.type = 'expense'), 0))::bigint as net
from public.transactions t
where t.archived_at is null and t.type in ('income','expense')
group by t.owner_id, date_trunc('month', t.tx_date);

-- Realisasi anggaran (FR-FIN-009): hanya expense; anggaran kategori induk mencakup subkategorinya.
create or replace view public.v_budget_realization with (security_invoker = true) as
select b.id as budget_id, b.owner_id, b.period, b.category_id, b.amount as budgeted,
  coalesce(sum(t.amount), 0)::bigint as spent,
  (b.amount - coalesce(sum(t.amount), 0))::bigint as remaining
from public.budgets b
left join public.categories c on (c.id = b.category_id or c.parent_id = b.category_id)
left join public.transactions t on t.category_id = c.id and t.type = 'expense' and t.archived_at is null
       and t.tx_date >= b.period and t.tx_date < (b.period + interval '1 month')::date
where b.archived_at is null
group by b.id;

create or replace view public.v_debt_progress with (security_invoker = true) as
select d.id as debt_id, d.owner_id, d.name, d.principal,
  coalesce(sum(t.amount), 0)::bigint as paid,
  (d.principal - coalesce(sum(t.amount), 0))::bigint as remaining
from public.debts d
left join public.transactions t on t.debt_id = d.id and t.archived_at is null
where d.archived_at is null
group by d.id;

create or replace view public.v_savings_progress with (security_invoker = true) as
select s.id as savings_goal_id, s.owner_id, s.name, s.target_amount,
  coalesce(sum(t.amount), 0)::bigint as saved
from public.savings_goals s
left join public.transactions t on t.savings_goal_id = s.id and t.archived_at is null
where s.archived_at is null
group by s.id;

-- Transfer atomik + idempoten (FR-FIN-003). p_op_id = kunci idempotensi (= transfer_group_id), dibuat klien
-- saat form dibuka dan dipakai ulang pada "coba lagi". Berjalan sebagai pemanggil (RLS berlaku).
create or replace function public.record_transfer(
  p_op_id uuid, p_from uuid, p_to uuid, p_amount bigint, p_date date, p_note text default ''
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_out public.transactions;
  v_in  public.transactions;
begin
  if p_op_id is null then raise exception 'Kunci idempotensi wajib.' using errcode = '22004'; end if;
  -- Serialkan pemanggilan dengan kunci yang sama (klik ganda paralel).
  perform pg_advisory_xact_lock(hashtextextended(p_op_id::text, 0));

  select * into v_out from public.transactions where transfer_group_id = p_op_id and transfer_direction = 'out';
  if found then
    select * into v_in from public.transactions where transfer_group_id = p_op_id and transfer_direction = 'in';
    if v_out.account_id = p_from and v_in.account_id = p_to and v_out.amount = p_amount then
      return p_op_id;                                   -- ulangan sah: tidak menggandakan
    end if;
    raise exception 'Kunci idempotensi sudah dipakai untuk transfer berbeda.' using errcode = '23505';
  end if;

  if p_amount is null or p_amount <= 0 then raise exception 'Nominal harus lebih dari 0.' using errcode = '23514'; end if;
  if p_from is null or p_to is null or p_from = p_to then
    raise exception 'Akun asal dan tujuan harus berbeda.' using errcode = '23514';
  end if;
  if p_date is null then raise exception 'Tanggal wajib.' using errcode = '22004'; end if;

  insert into public.transactions (tx_date, type, account_id, amount, transfer_group_id, transfer_direction, note)
  values (p_date, 'transfer', p_from, p_amount, p_op_id, 'out', coalesce(p_note, '')),
         (p_date, 'transfer', p_to,   p_amount, p_op_id, 'in',  coalesce(p_note, ''));
  return p_op_id;
end $$;
revoke execute on function public.record_transfer(uuid, uuid, uuid, bigint, date, text) from public, anon;
grant execute on function public.record_transfer(uuid, uuid, uuid, bigint, date, text) to authenticated;

-- Arsipkan transfer = arsipkan kedua sisinya sekaligus (satu sisi saja ditolak oleh pemicu pasangan).
create or replace function public.archive_transfer(p_group uuid) returns int
language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  update public.transactions set archived_at = now()
   where transfer_group_id = p_group and archived_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Transfer tidak ditemukan atau sudah diarsipkan.' using errcode = 'P0002'; end if;
  return n;
end $$;
revoke execute on function public.archive_transfer(uuid) from public, anon;
grant execute on function public.archive_transfer(uuid) to authenticated;
