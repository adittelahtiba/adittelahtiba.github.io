-- =============================================================================
-- 022_routines.sql — Rutinitas pribadi berulang per N hari dengan jam (leg day, upper body, cardio, rest day, dll.).
-- Idempotent. Prasyarat: 011 (apply_owner_private_rls), 018–021.
--
-- Jadwal dihitung, bukan disimpan: sebuah rutinitas "jatuh" pada tanggal D bila
--   D >= start_date, (D - start_date) kelipatan repeat_every_days, dan D <= end_date (jika ada).
-- routine_logs mencatat hasil per kejadian (selesai/dilewati); satu catatan per rutinitas per tanggal.
-- Sepenuhnya PRIBADI: hanya pemilik yang dapat melihat (is_shared dipaksa false; tidak dibagikan ke pasangan).
-- =============================================================================

create table if not exists public.routines (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id           uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  title             text not null check (length(btrim(title)) > 0),
  category          text not null default 'other' check (category in ('leg_day', 'upper_body', 'cardio', 'rest_day', 'habit', 'other')),
  start_date        date not null default current_date,
  end_date          date,
  repeat_every_days integer not null default 1 check (repeat_every_days between 1 and 365),
  time_of_day       time not null default '06:00',
  duration_minutes  integer check (duration_minutes is null or duration_minutes between 1 and 1440),
  is_active         boolean not null default true,
  notes             text,
  is_shared         boolean not null default false check (not is_shared),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, user_id),
  unique (household_id, id),
  check (end_date is null or end_date >= start_date)
);
create index if not exists routines_user_idx on public.routines (user_id, is_active);

create table if not exists public.routine_logs (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  routine_id   uuid not null,
  log_date     date not null,
  status       text not null default 'done' check (status in ('done', 'skipped')),
  note         text,
  is_shared    boolean not null default false check (not is_shared),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (routine_id, log_date),
  foreign key (routine_id, user_id) references public.routines (id, user_id) on delete cascade,
  foreign key (household_id, routine_id) references public.routines (household_id, id) on delete cascade
);
create index if not exists routine_logs_user_date_idx on public.routine_logs (user_id, log_date desc);

-- Apakah rutinitas jatuh pada tanggal tertentu? (satu definisi, dipakai trigger; UI memakai rumus yang sama)
create or replace function private.routine_occurs_on(p_start date, p_every integer, p_end date, p_day date)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_day >= p_start and (p_end is null or p_day <= p_end) and ((p_day - p_start) % p_every) = 0;
$$;

-- Catatan hanya boleh untuk tanggal kejadian yang valid dan tidak di masa depan (WIB).
create or replace function private.routine_log_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare r public.routines;
begin
  select * into r from public.routines where id = new.routine_id;
  if not private.routine_occurs_on(r.start_date, r.repeat_every_days, r.end_date, new.log_date) then
    raise exception 'Tanggal % bukan jadwal rutinitas ini.', new.log_date using errcode = 'P0001';
  end if;
  if new.log_date > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tidak dapat mencatat rutinitas untuk tanggal yang belum tiba.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists routine_log_guard on public.routine_logs;
create trigger routine_log_guard before insert or update of routine_id, log_date on public.routine_logs
  for each row execute function private.routine_log_guard();

call private.apply_owner_private_rls('public.routines');
call private.apply_owner_private_rls('public.routine_logs');
call private.apply_updated_at('public.routines');
call private.apply_updated_at('public.routine_logs');
