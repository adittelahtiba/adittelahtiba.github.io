-- =============================================================================
-- 011_health_schema.sql — Modul Health (data sensitif: PRIVAT per pemilik).
-- Idempotent. Prasyarat: 001–010.
--
-- Semua tabel health_* punya user_id (pemilik) dan is_shared (default false).
--  * Baca  : pemilik, atau anggota household bila pemilik menandai is_shared.
--  * Tulis : hanya pemilik (insert harus user_id = auth.uid()).
-- Catatan jujur: privasi ditegakkan lewat RLS; administrator project Supabase
-- (pemegang service_role / akses dashboard) tetap secara teknis dapat membaca.
-- document_path hanya menyimpan referensi teks; belum ada fitur unggah berkas.
-- =============================================================================

create or replace procedure private.apply_owner_private_rls(p_table regclass)
language plpgsql
set search_path = ''
as $$
declare
  v_name text := (select relname from pg_class where oid = p_table);
begin
  execute format('alter table %s enable row level security', p_table);
  execute format('revoke all on %s from anon, authenticated', p_table);
  execute format('grant select, insert, update, delete on %s to authenticated', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_select', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_insert', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_update', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_delete', p_table);
  execute format($f$create policy %I on %s for select to authenticated
    using (user_id = (select auth.uid()) or (is_shared and (select private.is_household_member(household_id))))$f$, v_name || '_select', p_table);
  execute format($f$create policy %I on %s for insert to authenticated
    with check (user_id = (select auth.uid()) and (select private.is_household_member(household_id)))$f$, v_name || '_insert', p_table);
  execute format($f$create policy %I on %s for update to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()) and (select private.is_household_member(household_id)))$f$, v_name || '_update', p_table);
  execute format($f$create policy %I on %s for delete to authenticated
    using (user_id = (select auth.uid()))$f$, v_name || '_delete', p_table);
end;
$$;
revoke all on procedure private.apply_owner_private_rls(regclass) from public, anon, authenticated;

create table if not exists public.health_activities (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id          uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  activity_type    text not null check (length(btrim(activity_type)) > 0),
  activity_date    date not null default current_date,
  duration_minutes integer check (duration_minutes is null or duration_minutes >= 0),
  quantity         numeric check (quantity is null or quantity >= 0),
  unit             text,
  notes            text,
  is_shared        boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists health_activities_user_idx on public.health_activities (user_id, activity_date desc);

create table if not exists public.health_schedules (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id       uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  title         text not null check (length(btrim(title)) > 0),
  schedule_type text not null default 'checkup' check (schedule_type in ('checkup', 'vaccination', 'dental', 'lab', 'therapy', 'other')),
  scheduled_at  timestamptz not null,
  location      text,
  status        text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  notes         text,
  is_shared     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists health_schedules_user_idx on public.health_schedules (user_id, scheduled_at);

create table if not exists public.health_records (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id       uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  record_type   text not null default 'other' check (record_type in ('diagnosis', 'lab_result', 'vaccination', 'allergy', 'procedure', 'other')),
  record_date   date not null default current_date,
  title         text not null check (length(btrim(title)) > 0),
  description   text,
  document_path text,
  is_shared     boolean not null default false,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists health_records_user_idx on public.health_records (user_id, record_date desc);

create table if not exists public.medication_records (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  name         text not null check (length(btrim(name)) > 0),
  dosage       text,
  frequency    text,
  start_date   date,
  end_date     date,
  notes        text,
  is_shared    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists medication_records_user_idx on public.medication_records (user_id);

create table if not exists public.health_appointments (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id          uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  appointment_date timestamptz not null,
  provider_name    text not null check (length(btrim(provider_name)) > 0),
  purpose          text,
  status           text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  notes            text,
  is_shared        boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists health_appointments_user_idx on public.health_appointments (user_id, appointment_date);

call private.apply_owner_private_rls('public.health_activities');
call private.apply_owner_private_rls('public.health_schedules');
call private.apply_owner_private_rls('public.health_records');
call private.apply_owner_private_rls('public.medication_records');
call private.apply_owner_private_rls('public.health_appointments');
call private.apply_updated_at('public.health_activities');
call private.apply_updated_at('public.health_schedules');
call private.apply_updated_at('public.health_records');
call private.apply_updated_at('public.medication_records');
call private.apply_updated_at('public.health_appointments');
