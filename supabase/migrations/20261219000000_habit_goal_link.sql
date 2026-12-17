-- LIFLOO migrasi 20261219000000 — tautan habit -> goal (Phase 10, Batch 8). ADITIF dan idempoten.
-- Satu habit boleh ditautkan ke satu goal (banyak habit per goal). Kolom nullable; data lama tidak berubah.
-- FK komposit (goal_id, owner_id) -> goals (id, owner_id) memastikan goal milik pemilik yang sama
-- (goals_id_owner_key dibuat di migrasi 20261212030000), ON DELETE RESTRICT seperti tasks.goal_id.
-- RLS/grants habits TIDAK diubah: kebijakan owner-only dan grant tabel yang ada otomatis mencakup kolom baru.
-- Rollback: lihat docs/PHASE10-PLAN.md (Batch 8) — drop kolom hanya bila belum dipakai.

alter table public.habits add column if not exists goal_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'habits_goal_owner_fk' and conrelid = 'public.habits'::regclass
  ) then
    alter table public.habits
      add constraint habits_goal_owner_fk foreign key (goal_id, owner_id)
      references public.goals (id, owner_id) on delete restrict;
  end if;
end $$;

create index if not exists habits_goal on public.habits (owner_id, goal_id) where goal_id is not null;
