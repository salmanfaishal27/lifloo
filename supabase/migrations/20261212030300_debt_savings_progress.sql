-- LIFLOO migrasi 10 — progres utang & tabungan (audit DB-002/DB-007; keputusan pemilik K2). Hanya menambah; aman dijalankan ulang.
--
-- KEPUTUSAN K2: pembayaran utang = transaksi EXPENSE ber-debt_id. Setoran tabungan = TRANSFER ke akun tabungan
--   yang ditautkan ke savings_goals.account_id; hanya SISI MASUK ('in') yang membawa savings_goal_id. Tidak ada jenis baru.
-- MASALAH   : view menjumlah semua transaksi ber-debt_id/savings_goal_id tanpa filter jenis -> income dihitung "paid",
--             dua sisi transfer dihitung ganda (transfer 100 -> saved 200).
-- SOLUSI    : (1) CHECK debt_id => type='expense'; savings_goal_id => type='transfer' dan transfer_direction='in'.
--             (2) trigger: sisi masuk ber-savings_goal_id harus ke akun yang ditautkan ke tabungan itu (milik owner sama).
--             (3) view: utang hanya expense; tabungan hanya sisi masuk transfer. (4) record_transfer menerima
--             p_savings_goal_id opsional (tanda tangan lama diganti; hak akses sama).
-- DATA LAMA : CHECK dibuat NOT VALID lalu divalidasi; bila ada baris lama yang melanggar -> WARNING, migrasi tidak gagal,
--             data tidak diubah, view tetap hanya menghitung baris yang sesuai aturan.
-- REGRESI   : rendah (utang/tabungan belum dipakai UI). Pemanggil record_transfer dengan 5-6 argumen tetap jalan.

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tx_debt_only_expense' and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions add constraint tx_debt_only_expense
      check (debt_id is null or type = 'expense') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tx_savings_only_transfer_in' and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions add constraint tx_savings_only_transfer_in
      check (savings_goal_id is null or (type = 'transfer' and transfer_direction = 'in')) not valid;
  end if;
  begin
    alter table public.transactions validate constraint tx_debt_only_expense;
  exception when check_violation then
    raise warning 'Data lama melanggar tx_debt_only_expense; constraint tetap NOT VALID. Perbaiki data lalu jalankan ulang.';
  end;
  begin
    alter table public.transactions validate constraint tx_savings_only_transfer_in;
  exception when check_violation then
    raise warning 'Data lama melanggar tx_savings_only_transfer_in; constraint tetap NOT VALID. Perbaiki data lalu jalankan ulang.';
  end;
end $$;

create or replace function public.tx_links_validate() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.savings_goal_id is not null and (tg_op = 'INSERT' or new.savings_goal_id is distinct from old.savings_goal_id
                                           or new.account_id is distinct from old.account_id) then
    if not exists (select 1 from public.savings_goals s where s.id = new.savings_goal_id and s.owner_id = new.owner_id) then
      raise exception 'Target tabungan tidak ditemukan.' using errcode = '23503';
    end if;
    if not exists (select 1 from public.savings_goals s where s.id = new.savings_goal_id and s.owner_id = new.owner_id
                   and s.account_id = new.account_id) then
      raise exception 'Setoran tabungan harus masuk ke akun yang ditautkan ke target tabungan.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tx_links_validate_trg on public.transactions;
create trigger tx_links_validate_trg before insert or update on public.transactions
  for each row execute function public.tx_links_validate();
revoke execute on function public.tx_links_validate() from public, anon;

-- Views: nama & urutan kolom sama (create or replace aman).
create or replace view public.v_debt_progress with (security_invoker = true) as
select d.id as debt_id, d.owner_id, d.name, d.principal,
  coalesce(sum(t.amount), 0)::bigint as paid,
  (d.principal - coalesce(sum(t.amount), 0))::bigint as remaining
from public.debts d
left join public.transactions t on t.debt_id = d.id and t.archived_at is null and t.type = 'expense'
where d.archived_at is null
group by d.id;

create or replace view public.v_savings_progress with (security_invoker = true) as
select s.id as savings_goal_id, s.owner_id, s.name, s.target_amount,
  coalesce(sum(t.amount), 0)::bigint as saved
from public.savings_goals s
left join public.transactions t on t.savings_goal_id = s.id and t.archived_at is null
  and t.type = 'transfer' and t.transfer_direction = 'in'
where s.archived_at is null
group by s.id;

-- record_transfer + p_savings_goal_id (opsional; dipasang hanya pada sisi masuk). Tanda tangan lama dihapus agar tidak ambigu.
drop function if exists public.record_transfer(uuid, uuid, uuid, bigint, date, text);
create or replace function public.record_transfer(
  p_op_id uuid, p_from uuid, p_to uuid, p_amount bigint, p_date date, p_note text default '',
  p_savings_goal_id uuid default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_out public.transactions;
  v_in  public.transactions;
begin
  if p_op_id is null then raise exception 'Kunci idempotensi wajib.' using errcode = '22004'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_op_id::text, 0));

  select * into v_out from public.transactions where transfer_group_id = p_op_id and transfer_direction = 'out';
  if found then
    if v_out.archived_at is not null then
      raise exception 'Transfer dengan kunci ini sudah diarsipkan; gunakan kunci baru untuk transfer baru.' using errcode = '55000';
    end if;
    select * into v_in from public.transactions where transfer_group_id = p_op_id and transfer_direction = 'in';
    if v_out.account_id = p_from and v_in.account_id = p_to and v_out.amount = p_amount
       and v_in.savings_goal_id is not distinct from p_savings_goal_id then
      return p_op_id;
    end if;
    raise exception 'Kunci idempotensi sudah dipakai untuk transfer berbeda.' using errcode = '23505';
  end if;

  if p_amount is null or p_amount <= 0 then raise exception 'Nominal harus lebih dari 0.' using errcode = '23514'; end if;
  if p_from is null or p_to is null or p_from = p_to then
    raise exception 'Akun asal dan tujuan harus berbeda.' using errcode = '23514';
  end if;
  if p_date is null then raise exception 'Tanggal wajib.' using errcode = '22004'; end if;

  insert into public.transactions (tx_date, type, account_id, amount, transfer_group_id, transfer_direction, note)
  values (p_date, 'transfer', p_from, p_amount, p_op_id, 'out', coalesce(p_note, ''));
  insert into public.transactions (tx_date, type, account_id, amount, transfer_group_id, transfer_direction, note, savings_goal_id)
  values (p_date, 'transfer', p_to, p_amount, p_op_id, 'in', coalesce(p_note, ''), p_savings_goal_id);
  return p_op_id;
end $$;
revoke execute on function public.record_transfer(uuid, uuid, uuid, bigint, date, text, uuid) from public, anon;
grant execute on function public.record_transfer(uuid, uuid, uuid, bigint, date, text, uuid) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.record_transfer(uuid, uuid, uuid, bigint, date, text, uuid) to service_role;
    grant execute on function public.tx_links_validate() to service_role;
  end if;
end $$;
