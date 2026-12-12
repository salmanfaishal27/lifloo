-- LIFLOO migrasi 6 — kolom untuk fitur Financial Health (hanya menambah; tidak mengubah migrasi lama).
-- Aman dijalankan ulang: setiap kolom ditambahkan hanya bila belum ada, dan pengisian awal
-- (backfill) hanya berjalan saat kolom pertama kali dibuat sehingga pilihan pemilik tidak tertimpa.
-- Default aman: akun = 'other' (tidak dihitung sebagai kas maupun dana darurat), kategori = false.

-- Tujuan akun: spendable (kas untuk tagihan) | emergency (dana darurat) | other.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'accounts' and column_name = 'purpose') then
    alter table public.accounts
      add column purpose text not null default 'other' check (purpose in ('spendable', 'emergency', 'other'));
    -- Bank, tunai, dan e-wallet yang sudah ada dianggap kas yang dapat dibelanjakan.
    update public.accounts set purpose = 'spendable' where type in ('bank', 'cash', 'ewallet');
  end if;
end $$;

-- Penanda kategori: kebutuhan pokok, pengeluaran tetap, pembayaran utang/cicilan.
alter table public.categories add column if not exists is_essential boolean not null default false;
alter table public.categories add column if not exists is_fixed boolean not null default false;
alter table public.categories add column if not exists is_debt boolean not null default false;

comment on column public.accounts.purpose is 'Financial Health: spendable | emergency | other';
comment on column public.categories.is_essential is 'Financial Health: kebutuhan pokok (essential) vs diskresioner';
comment on column public.categories.is_fixed is 'Financial Health: pengeluaran tetap (tagihan, sewa, cicilan) vs variabel';
comment on column public.categories.is_debt is 'Financial Health: pembayaran utang/cicilan';
-- Ambang Financial Health disimpan di app_settings (key = ''financeHealth'', value = JSON ambang); tanpa perubahan skema.
