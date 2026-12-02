-- =============================================================================
-- 021_household_time.sql — Jam (waktu) pada tugas rumah dan jadwal perawatan. Idempotent.
-- Prasyarat: 005, 017–020. Kolom jam bersifat opsional; tanpa jam, perilaku lama tetap.
-- Tugas berulang: jam ikut disalin ke tugas berikutnya (complete_household_task).
-- =============================================================================

alter table public.household_tasks        add column if not exists due_time       time;
alter table public.maintenance_schedules  add column if not exists scheduled_time time;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'household_tasks_due_time_needs_date') then
    alter table public.household_tasks add constraint household_tasks_due_time_needs_date check (due_time is null or due_date is not null);
  end if;
end $$;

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
      (title, description, category, assigned_to, priority, status, start_date, due_date, due_time, recurrence, notes)
    values
      (v_task.title, v_task.description, v_task.category, v_task.assigned_to, v_task.priority, 'todo',
       v_next_start, v_next_due, v_task.due_time, v_task.recurrence, v_task.notes);
  end if;

  return v_task;
end;
$$;

revoke all on function public.complete_household_task(uuid) from public, anon;
grant execute on function public.complete_household_task(uuid) to authenticated;
