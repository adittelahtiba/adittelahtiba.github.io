-- =============================================================================
-- 005_household_schema.sql — Modul Household.
-- Idempotent. Prasyarat: 001–004.
--
--  * household_tasks: tugas rumah, bisa berulang. complete_household_task() menandai
--    selesai dan membuat tugas berikutnya secara atomik.
--  * assets: SATU-SATUNYA sumber inventaris (modul Asset & Future hanya menampilkan view).
--    Dapat ditautkan ke permintaan pembelian (satu aset per permintaan).
--  * maintenance_schedules, grocery_lists, grocery_items.
-- =============================================================================

-- ---------- household_tasks ----------
create table if not exists public.household_tasks (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id()
                 references public.households (id) on delete cascade,
  title        text not null check (length(btrim(title)) > 0),
  description  text,
  category     text,
  assigned_to  uuid references public.profiles (user_id) on delete set null,
  priority     text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status       text not null default 'todo' check (status in ('todo', 'in_progress', 'done', 'cancelled')),
  start_date   date,
  due_date     date,
  completed_at timestamptz,
  recurrence   text not null default 'none' check (recurrence in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  notes        text,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, id),
  check (start_date is null or due_date is null or due_date >= start_date)
);
create index if not exists household_tasks_status_due_idx on public.household_tasks (household_id, status, due_date);
create index if not exists household_tasks_assigned_idx on public.household_tasks (assigned_to);

-- completed_at selalu konsisten dengan status.
create or replace function private.task_completed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'done' then
    new.completed_at := coalesce(new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists task_completed_at on public.household_tasks;
create trigger task_completed_at
  before insert or update of status on public.household_tasks
  for each row execute function private.task_completed_at();

-- ---------- assets ----------
create table if not exists public.assets (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null default private.current_household_id()
                        references public.households (id) on delete cascade,
  name                text not null check (length(btrim(name)) > 0),
  category            text,
  brand               text,
  model               text,
  serial_number       text,
  purchase_date       date,
  purchase_price      numeric(15,2) check (purchase_price >= 0),
  current_value       numeric(15,2) check (current_value >= 0),
  condition           text not null default 'good' check (condition in ('new', 'good', 'fair', 'poor', 'broken')),
  location            text,
  purchase_request_id uuid,
  notes               text,
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, purchase_request_id)
    references public.purchase_requests (household_id, id) on delete set null (purchase_request_id)
);
create unique index if not exists assets_purchase_request_uidx on public.assets (purchase_request_id) where purchase_request_id is not null;
create index if not exists assets_household_idx on public.assets (household_id, category);

-- ---------- maintenance_schedules ----------
create table if not exists public.maintenance_schedules (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id()
                     references public.households (id) on delete cascade,
  asset_id         uuid,
  title            text not null check (length(btrim(title)) > 0),
  maintenance_type text,
  scheduled_date   date not null,
  completed_date   date,
  estimated_cost   numeric(15,2) check (estimated_cost >= 0),
  actual_cost      numeric(15,2) check (actual_cost >= 0),
  status           text not null default 'scheduled' check (status in ('scheduled', 'in_progress', 'completed', 'cancelled')),
  assigned_to      uuid references public.profiles (user_id) on delete set null,
  notes            text,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, asset_id)
    references public.assets (household_id, id) on delete set null (asset_id)
);
create index if not exists maintenance_household_date_idx on public.maintenance_schedules (household_id, status, scheduled_date);
create index if not exists maintenance_asset_idx on public.maintenance_schedules (asset_id);

-- ---------- grocery ----------
create table if not exists public.grocery_lists (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id()
                 references public.households (id) on delete cascade,
  name         text not null check (length(btrim(name)) > 0),
  status       text not null default 'active' check (status in ('active', 'completed', 'archived')),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, id)
);

create table if not exists public.grocery_items (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null default private.current_household_id()
                    references public.households (id) on delete cascade,
  grocery_list_id uuid not null,
  name            text not null check (length(btrim(name)) > 0),
  quantity        numeric(10,2) not null default 1 check (quantity > 0),
  unit            text,
  estimated_price numeric(15,2) check (estimated_price >= 0),
  is_purchased    boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (household_id, grocery_list_id)
    references public.grocery_lists (household_id, id) on delete cascade
);
create index if not exists grocery_items_list_idx on public.grocery_items (grocery_list_id);

-- ---------- RLS + updated_at ----------
call private.apply_household_rls('public.household_tasks');
call private.apply_household_rls('public.assets');
call private.apply_household_rls('public.maintenance_schedules');
call private.apply_household_rls('public.grocery_lists');
call private.apply_household_rls('public.grocery_items');
call private.apply_updated_at('public.household_tasks');
call private.apply_updated_at('public.assets');
call private.apply_updated_at('public.maintenance_schedules');
call private.apply_updated_at('public.grocery_lists');
call private.apply_updated_at('public.grocery_items');

-- ---------- view ----------
create or replace view public.v_grocery_list_summary
with (security_invoker = true) as
select
  l.id as grocery_list_id,
  l.household_id,
  l.name,
  l.status,
  l.created_at,
  count(i.id) as item_count,
  count(i.id) filter (where i.is_purchased) as purchased_count,
  coalesce(sum(i.quantity * i.estimated_price), 0) as estimated_total
from public.grocery_lists l
left join public.grocery_items i on i.grocery_list_id = l.id
group by l.id;

revoke all on public.v_grocery_list_summary from anon, authenticated;
grant select on public.v_grocery_list_summary to authenticated;

-- -----------------------------------------------------------------------------
-- Selesaikan tugas (atomik). Jika tugas berulang, buat tugas berikutnya dengan
-- tenggat bergeser per interval, dan tidak pernah di masa lalu.
-- SECURITY INVOKER: RLS tetap berlaku.
-- -----------------------------------------------------------------------------
create or replace function public.complete_household_task(p_task_id uuid)
returns public.household_tasks
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_task     public.household_tasks;
  v_interval interval;
  v_next_due date;
  v_next_start date;
begin
  select * into v_task from public.household_tasks where id = p_task_id for update;
  if not found then
    raise exception 'Tugas tidak ditemukan.' using errcode = 'P0002';
  end if;
  if v_task.status in ('done', 'cancelled') then
    raise exception 'Tugas ini sudah selesai atau dibatalkan.' using errcode = 'P0001';
  end if;

  update public.household_tasks set status = 'done' where id = v_task.id returning * into v_task;

  if v_task.recurrence <> 'none' then
    v_interval := case v_task.recurrence
      when 'daily'   then interval '1 day'
      when 'weekly'  then interval '1 week'
      when 'monthly' then interval '1 month'
      when 'yearly'  then interval '1 year'
    end;
    v_next_due := (coalesce(v_task.due_date, current_date) + v_interval)::date;
    while v_next_due < current_date loop
      v_next_due := (v_next_due + v_interval)::date;
    end loop;
    v_next_start := case
      when v_task.start_date is not null and v_task.due_date is not null then v_next_due - (v_task.due_date - v_task.start_date)
      else null
    end;

    insert into public.household_tasks
      (title, description, category, assigned_to, priority, status, start_date, due_date, recurrence, notes)
    values
      (v_task.title, v_task.description, v_task.category, v_task.assigned_to, v_task.priority, 'todo',
       v_next_start, v_next_due, v_task.recurrence, v_task.notes);
  end if;

  return v_task;
end;
$$;

revoke all on function public.complete_household_task(uuid) from public, anon;
grant execute on function public.complete_household_task(uuid) to authenticated;
