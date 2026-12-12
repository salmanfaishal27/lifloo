-- LIFLOO migrasi 8 — perbaikan trigger & RPC (audit DB-003, DB-004, DB-005, DB-001 bagian bills).
-- Hanya create or replace / drop-create trigger: aman dijalankan ulang; tidak mengubah data.
-- Hak EXECUTE fungsi diatur di migrasi 9 (create or replace mempertahankan ACL yang ada).

-- DB-003 (Low) categories_validate hanya memeriksa baris yang diubah.
--   Masalah : memindahkan induk menjadi subkategori menghasilkan 3 tingkat; mengubah kind induk membuat anak tak sejenis.
--   Solusi  : tolak (a) baris yang punya anak diberi parent_id, (b) perubahan kind bila ada anak berbeda jenis.
--   Regresi : rendah; hanya mempersempit update yang sebelumnya merusak model.
create or replace function public.categories_validate() returns trigger
language plpgsql set search_path = '' as $$
declare p public.categories;
begin
  if new.parent_id is not null then
    select * into p from public.categories where id = new.parent_id;
    if not found then raise exception 'Kategori induk tidak ditemukan.' using errcode = '23503'; end if;
    if p.parent_id is not null then raise exception 'Subkategori hanya satu tingkat.' using errcode = '23514'; end if;
    if p.kind <> new.kind then raise exception 'Jenis subkategori harus sama dengan induknya.' using errcode = '23514'; end if;
    if p.owner_id <> new.owner_id then raise exception 'Kategori induk milik pemilik lain.' using errcode = '23514'; end if;
    if tg_op = 'UPDATE' and exists (select 1 from public.categories c where c.parent_id = new.id) then
      raise exception 'Kategori yang punya subkategori tidak boleh menjadi subkategori (maksimal satu tingkat).' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.kind is distinct from old.kind
     and exists (select 1 from public.categories c where c.parent_id = new.id and c.kind <> new.kind) then
    raise exception 'Jenis kategori tidak boleh diubah selama subkategorinya berjenis lain.' using errcode = '23514';
  end if;
  return new;
end $$;

-- DB-004 (Low) tx_validate: akun arsip hanya dicek saat INSERT; kategori arsip tidak dicek.
--   Masalah : UPDATE dapat memindahkan transaksi ke akun terarsip; transaksi baru boleh memakai kategori terarsip.
--   Solusi  : cek arsip saat INSERT atau saat account_id/category_id berubah (mengarsipkan transaksi itu sendiri
--             atau mengubah kolom lain TIDAK terdampak, jadi transaksi lama di akun/kategori terarsip tetap bisa diarsipkan/diedit).
--   Regresi : rendah; UI yang memilih kategori terarsip kini ditolak (memang tak semestinya tampil).
create or replace function public.tx_validate() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.accounts a where a.id = new.account_id and a.owner_id = new.owner_id) then
    raise exception 'Akun tidak ditemukan.' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.account_id is distinct from old.account_id)
     and exists (select 1 from public.accounts a where a.id = new.account_id and a.archived_at is not null) then
    raise exception 'Akun sudah diarsipkan.' using errcode = '23514';
  end if;
  if new.type in ('income','expense') and not exists
     (select 1 from public.categories c where c.id = new.category_id and c.kind = new.type and c.owner_id = new.owner_id) then
    raise exception 'Jenis kategori tidak cocok dengan jenis transaksi.' using errcode = '23514';
  end if;
  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and exists (select 1 from public.categories c where c.id = new.category_id and c.archived_at is not null) then
    raise exception 'Kategori sudah diarsipkan.' using errcode = '23514';
  end if;
  return new;
end $$;

-- DB-005 (Low) record_transfer: replay setelah transfer diarsipkan mengembalikan sukses tanpa transfer aktif.
--   Masalah : klien yang mengulang dengan p_op_id lama mengira transfer tercatat padahal sudah diarsipkan.
--   Solusi  : grup yang ada tetapi terarsip -> error 55000; klien harus memakai p_op_id baru untuk transfer baru.
--   Regresi : rendah; jalur lain (replay sah, kunci dipakai transfer berbeda) tidak berubah.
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
    if v_out.archived_at is not null then
      raise exception 'Transfer dengan kunci ini sudah diarsipkan; gunakan kunci baru untuk transfer baru.' using errcode = '55000';
    end if;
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

-- DB-001 (bagian bills.category_id): tagihan = pengeluaran, kategori harus berjenis expense.
--   (Kepemilikan kategori dijaga FK komposit di migrasi 7.) Hanya memeriksa saat category_id diisi/diubah.
create or replace function public.bills_validate() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and not exists (select 1 from public.categories c where c.id = new.category_id and c.kind = 'expense' and c.owner_id = new.owner_id) then
    raise exception 'Kategori tagihan harus kategori pengeluaran.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists bills_validate_trg on public.bills;
create trigger bills_validate_trg before insert or update on public.bills
  for each row execute function public.bills_validate();
