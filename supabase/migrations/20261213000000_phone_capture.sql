-- LIFLOO migrasi 11 — catat cepat dari HP (iPhone Shortcuts / HTTP Shortcuts) TANPA membuka website.
-- Idempoten. Tidak mengubah data/pilihan pemilik.
--
-- Model keamanan (hak paling minimum):
--   * Satu fungsi RPC `capture_transaction` yang boleh dipanggil `anon` (kunci publishable, memang publik).
--   * Pemanggil membuktikan diri dengan TOKEN panjang (>= 32 karakter) yang hanya disimpan sebagai hash SHA-256
--     di `capture_tokens`; token asli tidak pernah ada di database, repo, atau chat.
--   * Fungsi HANYA dapat MENAMBAH satu pengeluaran/pemasukan untuk pemilik token. Tidak bisa membaca, mengubah,
--     menghapus, memindahkan transfer, atau menyentuh tabel lain. Bocor token = paling banyak transaksi palsu
--     yang tampak jelas (catatan berakhiran "· HP") dan bisa diarsipkan; token dicabut dengan satu UPDATE.
--   * Batas: nominal <= Rp 100 juta, tanggal dalam 45 hari terakhir s/d besok, 60 catatan per 10 menit per token.
--   * Idempoten bila HP mengirim p_op_id (UUID) = id transaksi; tanpa p_op_id server membuat id sendiri.
--   * Kunci service-role TIDAK dipakai di mana pun.

create table if not exists public.capture_tokens (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'hp' check (length(btrim(label)) between 1 and 40),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
alter table public.capture_tokens enable row level security;     -- tanpa policy: tidak terbaca klien mana pun
revoke all on public.capture_tokens from public, anon, authenticated;

create table if not exists public.capture_events (
  id bigint generated always as identity primary key,
  token_id uuid not null references public.capture_tokens(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists capture_events_token_time on public.capture_events (token_id, created_at desc);
alter table public.capture_events enable row level security;
revoke all on public.capture_events from public, anon, authenticated;

create or replace function public.capture_transaction(
  p_token text,
  p_kind text,
  p_amount bigint,
  p_account text default null,
  p_category text default null,
  p_note text default '',
  p_date date default null,
  p_op_id uuid default null          -- opsional: bila dikirim, kirim ulang tidak menggandakan; bila kosong server membuat id
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hash text;
  v_tok public.capture_tokens;
  v_acc public.accounts;
  v_cat public.categories;
  v_existing public.transactions;
  v_date date;
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_note text;
  v_n int;
  v_balance bigint;
  v_created boolean := true;
  v_op uuid;
  v_kind text;
begin
  -- 1. otentikasi token (pesan seragam; jeda kecil agar menebak tidak praktis)
  if p_token is null or length(p_token) < 32 or length(p_token) > 200 then
    perform pg_sleep(1);
    raise exception 'Invalid token.' using errcode = '28000';
  end if;
  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  select * into v_tok from public.capture_tokens where token_hash = v_hash and revoked_at is null;
  if not found then
    perform pg_sleep(1);
    raise exception 'Invalid token.' using errcode = '28000';
  end if;

  -- 2. batas laju: 60 catatan / 10 menit / token
  delete from public.capture_events where created_at < now() - interval '1 day';
  select count(*) into v_n from public.capture_events where token_id = v_tok.id and created_at > now() - interval '10 minutes';
  if v_n >= 60 then raise exception 'Too many entries in 10 minutes. Try again later.' using errcode = '54000'; end if;

  -- 3. validasi masukan
  v_op := coalesce(p_op_id, gen_random_uuid());
  v_kind := case lower(btrim(coalesce(p_kind, '')))
              when 'expense' then 'expense' when 'pengeluaran' then 'expense'
              when 'income' then 'income' when 'pemasukan' then 'income' end;
  if v_kind is null then raise exception 'Type must be ''expense'' or ''income''.' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then
    raise exception 'Amount must be between 1 and 100,000,000.' using errcode = '22023';
  end if;
  v_date := coalesce(p_date, v_today);
  if v_date > v_today + 1 or v_date < v_today - 45 then
    raise exception 'Date must be within the last 45 days up to tomorrow.' using errcode = '22023';
  end if;
  v_note := left(btrim(coalesce(p_note, '')), 470) || ' · HP';

  -- 4. akun: nama persis (tanpa beda huruf besar/kecil), atau awalan yang tepat satu cocok
  select * into v_acc from public.accounts
   where owner_id = v_tok.owner_id and archived_at is null and lower(name) = lower(btrim(coalesce(p_account, '')));
  if not found then
    select count(*) into v_n from public.accounts
     where owner_id = v_tok.owner_id and archived_at is null and lower(name) like lower(btrim(coalesce(p_account, ''))) || '%'
       and btrim(coalesce(p_account, '')) <> '';
    if v_n = 1 then
      select * into v_acc from public.accounts
       where owner_id = v_tok.owner_id and archived_at is null and lower(name) like lower(btrim(p_account)) || '%';
    else
      raise exception 'Account not found or ambiguous: %', coalesce(p_account, '(empty)') using errcode = '23503';
    end if;
  end if;

  -- 5. kategori: nama persis sesuai jenis; kalau tidak ada -> Uncategorized (pengeluaran) / Other (pemasukan)
  select * into v_cat from public.categories
   where owner_id = v_tok.owner_id and archived_at is null and parent_id is null and kind = v_kind
     and lower(name) = lower(btrim(coalesce(p_category, '')));
  if not found then
    select * into v_cat from public.categories
     where owner_id = v_tok.owner_id and archived_at is null and parent_id is null and kind = v_kind
       and lower(name) = case when v_kind = 'expense' then 'uncategorized' else 'other' end;
    if not found then raise exception 'Category not found and no fallback category exists.' using errcode = '23503'; end if;
  end if;

  -- 6. idempoten: p_op_id (bila dikirim) = id transaksi
  perform pg_advisory_xact_lock(hashtextextended(v_op::text, 0));
  select * into v_existing from public.transactions where id = v_op;
  if found then
    if v_existing.owner_id = v_tok.owner_id and v_existing.type = v_kind and v_existing.amount = p_amount
       and v_existing.account_id = v_acc.id and v_existing.transfer_group_id is null then
      v_created := false;
    else
      raise exception 'This idempotency key was already used for a different transaction.' using errcode = '23505';
    end if;
  else
    insert into public.transactions (id, owner_id, tx_date, type, account_id, category_id, amount, note)
    values (v_op, v_tok.owner_id, v_date, v_kind, v_acc.id, v_cat.id, p_amount, v_note);
    insert into public.capture_events (token_id) values (v_tok.id);
  end if;
  update public.capture_tokens set last_used_at = now() where id = v_tok.id;

  select b.balance into v_balance from public.v_account_balances b where b.account_id = v_acc.id;
  return jsonb_build_object('ok', true, 'created', v_created, 'id', v_op, 'kind', v_kind, 'amount', p_amount,
    'date', v_date, 'account', v_acc.name, 'category', v_cat.name, 'balance_after', v_balance);
end $$;

revoke execute on function public.capture_transaction(text, text, bigint, text, text, text, date, uuid) from public, authenticated;
grant execute on function public.capture_transaction(text, text, bigint, text, text, text, date, uuid) to anon;
