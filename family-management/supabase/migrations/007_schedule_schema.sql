-- =============================================================================
-- 007_schedule_schema.sql — Modul Time & Schedule.
-- Idempotent. Prasyarat: 001–006.
--  * family_events + event_participants (peserta bisa anggota akun atau orang luar)
--  * family_goals (target bersama; progres dicatat manual — bukan saldo uang)
--  * future_milestones (opsional tertaut ke target)
-- =============================================================================

create table if not exists public.family_events (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null default private.current_household_id()
                   references public.households (id) on delete cascade,
  title          text not null check (length(btrim(title)) > 0),
  description    text,
  event_category text,
  start_at       timestamptz not null,
  end_at         timestamptz,
  location       text,
  is_all_day     boolean not null default false,
  status         text not null default 'planned' check (status in ('planned', 'confirmed', 'completed', 'cancelled')),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (household_id, id),
  check (end_at is null or end_at >= start_at)
);
create index if not exists family_events_household_start_idx on public.family_events (household_id, start_at);
create index if not exists family_events_status_idx on public.family_events (household_id, status);

create table if not exists public.family_goals (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id()
                  references public.households (id) on delete cascade,
  title         text not null check (length(btrim(title)) > 0),
  description   text,
  category      text,
  target_type   text not null default 'count' check (target_type in ('amount', 'count', 'percentage')),
  target_value  numeric(15,2) check (target_value > 0),
  current_value numeric(15,2) not null default 0 check (current_value >= 0),
  start_date    date,
  target_date   date,
  status        text not null default 'not_started' check (status in ('not_started', 'in_progress', 'on_hold', 'completed', 'cancelled')),
  priority      text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (household_id, id),
  check (start_date is null or target_date is null or target_date >= start_date)
);
create index if not exists family_goals_household_status_idx on public.family_goals (household_id, status);

create table if not exists public.future_milestones (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null default private.current_household_id()
                   references public.households (id) on delete cascade,
  title          text not null check (length(btrim(title)) > 0),
  description    text,
  category       text,
  target_date    date,
  status         text not null default 'planned' check (status in ('planned', 'in_progress', 'achieved', 'postponed', 'cancelled')),
  family_goal_id uuid,
  notes          text,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, family_goal_id)
    references public.family_goals (household_id, id) on delete set null (family_goal_id)
);
create index if not exists future_milestones_date_idx on public.future_milestones (household_id, target_date);
create index if not exists future_milestones_goal_idx on public.future_milestones (family_goal_id);

create table if not exists public.event_participants (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null default private.current_household_id()
                      references public.households (id) on delete cascade,
  event_id          uuid not null,
  profile_user_id   uuid references public.profiles (user_id) on delete cascade,
  participant_name  text,
  attendance_status text not null default 'invited' check (attendance_status in ('invited', 'attending', 'maybe', 'declined')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (profile_user_id is not null or length(btrim(coalesce(participant_name, ''))) > 0),
  foreign key (household_id, event_id)
    references public.family_events (household_id, id) on delete cascade
);
create index if not exists event_participants_event_idx on public.event_participants (event_id);
-- Anggota akun tidak boleh dobel dalam satu acara.
create unique index if not exists event_participants_profile_uidx
  on public.event_participants (event_id, profile_user_id) where profile_user_id is not null;

call private.apply_household_rls('public.family_events');
call private.apply_household_rls('public.family_goals');
call private.apply_household_rls('public.future_milestones');
call private.apply_household_rls('public.event_participants');
call private.apply_updated_at('public.family_events');
call private.apply_updated_at('public.family_goals');
call private.apply_updated_at('public.future_milestones');
call private.apply_updated_at('public.event_participants');

-- Progres target dihitung, tidak disimpan (hindari dua nilai yang bisa bertentangan).
create or replace view public.v_family_goal_progress
with (security_invoker = true) as
select
  g.id as goal_id,
  g.household_id,
  g.title,
  g.target_type,
  g.target_value,
  g.current_value,
  g.status,
  g.target_date,
  case when g.target_value is null or g.target_value = 0 then null
       else round(least(g.current_value / g.target_value * 100, 100), 1) end as progress_pct
from public.family_goals g;

revoke all on public.v_family_goal_progress from anon, authenticated;
grant select on public.v_family_goal_progress to authenticated;
