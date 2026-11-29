-- =============================================================================
-- 010_spiritual_schema.sql — Modul Spiritual.
-- Idempotent. Prasyarat: 001–009.
--
--  * spiritual_goals.current_value DIAMBIL dari riwayat spiritual_goal_progress
--    (trigger menghitung ulang SUM). Nilai tidak bisa diubah langsung, sehingga
--    tidak mungkin berbeda dari riwayatnya. Status otomatis completed/active.
--  * spiritual_activities.user_id NULL berarti aktivitas bersama (suami & istri).
-- =============================================================================

create table if not exists public.spiritual_activities (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id()
                     references public.households (id) on delete cascade,
  activity_name    text not null check (length(btrim(activity_name)) > 0),
  category         text,
  activity_date    date not null default current_date,
  user_id          uuid references public.profiles (user_id) on delete set null,
  duration_minutes integer check (duration_minutes is null or duration_minutes >= 0),
  status           text not null default 'done' check (status in ('planned', 'done', 'skipped')),
  notes            text,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists spiritual_activities_date_idx on public.spiritual_activities (household_id, activity_date desc);

create table if not exists public.spiritual_goals (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id()
                  references public.households (id) on delete cascade,
  title         text not null check (length(btrim(title)) > 0),
  description   text,
  goal_type     text not null default 'count' check (goal_type in ('count', 'minutes', 'pages', 'days', 'amount')),
  target_value  numeric check (target_value is null or target_value > 0),
  current_value numeric not null default 0 check (current_value >= 0),
  period_start  date,
  period_end    date,
  status        text not null default 'active' check (status in ('active', 'completed', 'paused', 'cancelled')),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (period_end is null or period_start is null or period_end >= period_start),
  unique (household_id, id)
);

create table if not exists public.spiritual_goal_progress (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id()
                  references public.households (id) on delete cascade,
  goal_id       uuid not null,
  progress_date date not null default current_date,
  amount        numeric not null check (amount > 0),
  notes         text,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (household_id, goal_id) references public.spiritual_goals (household_id, id) on delete cascade
);
create index if not exists spiritual_goal_progress_goal_idx on public.spiritual_goal_progress (goal_id, progress_date desc);

-- ---------- Trigger: current_value & status dari riwayat ----------
create or replace function private.spiritual_goal_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.current_value := 0;
  elsif new.current_value is distinct from old.current_value and pg_trigger_depth() < 2 then
    raise exception 'Capaian dihitung dari riwayat progres; tambahkan progres, bukan mengubah nilai.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function private.spiritual_goal_recalc()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_goal uuid := coalesce(new.goal_id, old.goal_id);
  v_sum  numeric;
begin
  select coalesce(sum(amount), 0) into v_sum from public.spiritual_goal_progress where goal_id = v_goal;
  update public.spiritual_goals g
     set current_value = v_sum,
         status = case
           when g.target_value is not null and v_sum >= g.target_value and g.status = 'active' then 'completed'
           when g.status = 'completed' and (g.target_value is null or v_sum < g.target_value) then 'active'
           else g.status end
   where g.id = v_goal;
  return null;
end;
$$;

drop trigger if exists spiritual_goal_guard on public.spiritual_goals;
create trigger spiritual_goal_guard
  before insert or update on public.spiritual_goals
  for each row execute function private.spiritual_goal_guard();

drop trigger if exists spiritual_goal_recalc on public.spiritual_goal_progress;
create trigger spiritual_goal_recalc
  after insert or update of amount or delete on public.spiritual_goal_progress
  for each row execute function private.spiritual_goal_recalc();

-- ---------- RLS ----------
call private.apply_household_rls('public.spiritual_activities');
call private.apply_household_rls('public.spiritual_goals');
call private.apply_household_rls('public.spiritual_goal_progress');
call private.apply_updated_at('public.spiritual_activities');
call private.apply_updated_at('public.spiritual_goals');

-- ---------- View ----------
create or replace view public.v_spiritual_goal_progress
with (security_invoker = true) as
select
  g.id as goal_id, g.household_id, g.title, g.goal_type, g.target_value, g.current_value, g.status,
  g.period_start, g.period_end,
  case when g.target_value is null then null
       else round(least(g.current_value / g.target_value * 100, 100), 1) end as progress_pct
from public.spiritual_goals g;

revoke all on public.v_spiritual_goal_progress from anon, authenticated;
grant select on public.v_spiritual_goal_progress to authenticated;
