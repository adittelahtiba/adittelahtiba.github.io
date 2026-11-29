-- =============================================================================
-- 013_career_schema.sql — Modul Career & Personal Development. Idempotent. Prasyarat: 001–012.
-- Setiap catatan punya pemilik (user_id = Aditya/Ryka) dan terlihat oleh household.
-- Sesuai spesifikasi, TIDAK ada kolom gaji (pendapatan dicatat di Financial).
-- =============================================================================

create table if not exists public.career_goals (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id             uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  title               text not null check (length(btrim(title)) > 0),
  description         text,
  goal_category       text,
  target_date         date,
  priority            text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status              text not null default 'active' check (status in ('active', 'completed', 'paused', 'cancelled')),
  progress_percentage numeric(5,2) not null default 0 check (progress_percentage between 0 and 100),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists career_goals_user_idx on public.career_goals (household_id, user_id);

-- Progres 100% pada target aktif otomatis menjadikannya selesai.
create or replace function private.progress_completes_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.progress_percentage >= 100 and new.status in ('active', 'in_progress') then
    new.status := 'completed';
  end if;
  return new;
end;
$$;
drop trigger if exists progress_completes_status on public.career_goals;
create trigger progress_completes_status before insert or update of progress_percentage on public.career_goals
  for each row execute function private.progress_completes_status();

create table if not exists public.learning_activities (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id             uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  title               text not null check (length(btrim(title)) > 0),
  learning_type       text not null default 'course' check (learning_type in ('course', 'book', 'workshop', 'certification', 'mentoring', 'other')),
  provider            text,
  start_date          date,
  end_date            date,
  status              text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'dropped')),
  progress_percentage numeric(5,2) not null default 0 check (progress_percentage between 0 and 100),
  certificate_url     text check (certificate_url is null or certificate_url ~* '^https?://'),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists learning_activities_user_idx on public.learning_activities (household_id, user_id);
drop trigger if exists progress_completes_status on public.learning_activities;
create trigger progress_completes_status before insert or update of progress_percentage on public.learning_activities
  for each row execute function private.progress_completes_status();

create table if not exists public.skills (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id           uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  name              text not null check (length(btrim(name)) > 0),
  category          text,
  proficiency_level text not null default 'beginner' check (proficiency_level in ('beginner', 'intermediate', 'advanced', 'expert')),
  notes             text,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists skills_user_name_uniq on public.skills (household_id, user_id, lower(btrim(name)));

create table if not exists public.career_records (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id         uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  company_name    text not null check (length(btrim(company_name)) > 0),
  position        text not null check (length(btrim(position)) > 0),
  employment_type text not null default 'full_time' check (employment_type in ('full_time', 'part_time', 'contract', 'freelance', 'internship', 'self_employed')),
  start_date      date not null,
  end_date        date,
  status          text not null default 'current' check (status in ('current', 'past')),
  notes           text,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists career_records_user_idx on public.career_records (household_id, user_id, start_date desc);

call private.apply_household_rls('public.career_goals');
call private.apply_household_rls('public.learning_activities');
call private.apply_household_rls('public.skills');
call private.apply_household_rls('public.career_records');
call private.apply_updated_at('public.career_goals');
call private.apply_updated_at('public.learning_activities');
call private.apply_updated_at('public.skills');
call private.apply_updated_at('public.career_records');
