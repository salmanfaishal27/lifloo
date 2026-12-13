-- LIFLOO migrasi 14 — PHASE 6 Batch 1: pemindahan kategori massal "Uncategorized" -> kategori lain.
-- HANYA menambah SATU fungsi. Tidak ada tabel/kolom/view/trigger baru; tidak mengubah objek yang ada; tidak ada DROP/DELETE/TRUNCATE.
-- Idempoten (create or replace); aman dijalankan ulang di SQL Editor.
--
-- public.recategorize_transactions(p_from_category, p_to_category, p_ids) returns integer  (jumlah baris yang dipindah)
--   * security invoker: berjalan sebagai pemanggil, jadi RLS tabel transactions/categories berlaku (hanya data pemilik sendiri).
--   * p_from_category WAJIB kategori pengeluaran induk bernama "Uncategorized" (tidak peka huruf besar/kecil) milik pemanggil.
--     Fungsi ini TIDAK bisa dipakai memindahkan transaksi dari kategori lain.
--   * p_to_category WAJIB kategori pengeluaran aktif (tidak diarsipkan) milik pemanggil, berbeda dari p_from_category.
--   * Maksimal 200 id per panggilan (selebihnya: error 22023). id tak dikenal / milik orang lain / sudah bukan Uncategorized /
--     sudah diarsipkan / bukan pengeluaran -> dilewati diam-diam (tidak dihitung, tidak diubah).
--   * Atomik: satu UPDATE; gagal di tengah = tidak ada yang berubah. Trigger tx_validate tetap memeriksa tiap baris.
--   * Idempoten secara alami: panggilan ulang dengan id yang sama mengembalikan 0 (baris sudah tidak di Uncategorized).
--   * Hak: hanya `authenticated`; `public` dan `anon` dicabut.
-- Rollback:  drop function if exists public.recategorize_transactions(uuid, uuid, uuid[]);   (data yang sudah dipindah tidak berubah)

create or replace function public.recategorize_transactions(
  p_from_category uuid,
  p_to_category uuid,
  p_ids uuid[]
) returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_moved integer;
begin
  if p_from_category is null or p_to_category is null or p_ids is null then
    raise exception 'Kategori asal, kategori tujuan dan daftar id wajib diisi.' using errcode = '22004';
  end if;
  if cardinality(p_ids) > 200 then
    raise exception 'Maksimal 200 transaksi per panggilan.' using errcode = '22023';
  end if;
  if p_from_category = p_to_category then
    raise exception 'Kategori asal dan tujuan harus berbeda.' using errcode = '22023';
  end if;
  -- Kategori asal harus "Uncategorized" (pengeluaran, induk) milik pemanggil (RLS menyembunyikan milik orang lain).
  if not exists (
    select 1 from public.categories c
    where c.id = p_from_category and c.kind = 'expense' and c.parent_id is null and lower(btrim(c.name)) = 'uncategorized'
  ) then
    raise exception 'Kategori asal harus kategori pengeluaran "Uncategorized".' using errcode = '22023';
  end if;
  -- Kategori tujuan: harus ada (milik pemanggil), pengeluaran, belum diarsipkan.
  if not exists (select 1 from public.categories c where c.id = p_to_category) then
    raise exception 'Kategori tujuan tidak ditemukan.' using errcode = '23503';
  end if;
  if not exists (select 1 from public.categories c where c.id = p_to_category and c.kind = 'expense' and c.archived_at is null) then
    raise exception 'Kategori tujuan harus kategori pengeluaran yang aktif.' using errcode = '23514';
  end if;

  update public.transactions t
     set category_id = p_to_category
   where t.id = any (p_ids)
     and t.category_id = p_from_category
     and t.type = 'expense'
     and t.archived_at is null;
  get diagnostics v_moved = row_count;
  return v_moved;
end $$;

revoke execute on function public.recategorize_transactions(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.recategorize_transactions(uuid, uuid, uuid[]) to authenticated;
