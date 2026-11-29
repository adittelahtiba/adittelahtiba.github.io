-- =============================================================================
-- 014_parenting_schema.sql — Modul Parenting. Idempotent. Prasyarat: 001–013.
-- Modul disiapkan untuk masa depan: tabel children opsional (baru dipakai bila perlu).
-- Data anak sensitif: hanya anggota household (RLS), tanpa akses anon, dan
-- document_path hanya referensi teks (belum ada fitur unggah berkas).
-- =============================================================================

create table if not exists public.parenting_plans (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  title            text not null check (length(btrim(title)) > 0),
  description      text,
  category         text,
  target_date      date,
  priority         text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status           text not null default 'idea' check (status in ('idea', 'planned', 'in_progress', 'done', 'cancelled')),
  estimated_budget numeric(15,2) check (estimated_budget is null or estimated_budget >= 0),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (household_id, id)
);

create table if not exists public.parenting_activities (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  parenting_plan_id uuid,
  title             text not null check (length(btrim(title)) > 0),
  activity_date     date,
  category          text,
  status            text not null default 'planned' check (status in ('planned', 'done', 'cancelled')),
  notes             text,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (household_id, parenting_plan_id) references public.parenting_plans (household_id, id) on delete set null (parenting_plan_id)
);

create table if not exists public.children (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  name         text not null check (length(btrim(name)) > 0),
  birth_date   date,
  notes        text,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, id)
);

create table if not exists public.child_development_records (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  child_id      uuid not null,
  record_date   date not null default current_date,
  category      text,
  title         text not null check (length(btrim(title)) > 0),
  description   text,
  document_path text,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (household_id, child_id) references public.children (household_id, id) on delete cascade
);
create index if not exists child_dev_child_idx on public.child_development_records (child_id, record_date desc);

call private.apply_household_rls('public.parenting_plans');
call private.apply_household_rls('public.parenting_activities');
call private.apply_household_rls('public.children');
call private.apply_household_rls('public.child_development_records');
call private.apply_updated_at('public.parenting_plans');
call private.apply_updated_at('public.parenting_activities');
call private.apply_updated_at('public.children');
call private.apply_updated_at('public.child_development_records');
