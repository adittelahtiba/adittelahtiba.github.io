-- =============================================================================
-- 012_family_social_schema.sql — Modul Family & Social. Idempotent. Prasyarat: 001–011.
-- =============================================================================

create table if not exists public.family_contacts (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  name         text not null check (length(btrim(name)) > 0),
  relationship text,
  phone        text,
  email        text,
  address      text,
  birthday     date,
  notes        text,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, id)
);

create table if not exists public.social_activities (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  title            text not null check (length(btrim(title)) > 0),
  activity_type    text,
  event_date       timestamptz,
  location         text,
  estimated_budget numeric(15,2) check (estimated_budget is null or estimated_budget >= 0),
  actual_cost      numeric(15,2) check (actual_cost is null or actual_cost >= 0),
  status           text not null default 'planned' check (status in ('planned', 'done', 'cancelled')),
  notes            text,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (household_id, id)
);
create index if not exists social_activities_date_idx on public.social_activities (household_id, event_date desc);

create table if not exists public.social_activity_contacts (
  id                   uuid primary key default gen_random_uuid(),
  household_id         uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  social_activity_id   uuid not null,
  contact_id           uuid not null,
  participation_status text not null default 'invited' check (participation_status in ('invited', 'confirmed', 'declined', 'attended')),
  created_by           uuid default auth.uid() references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  foreign key (household_id, social_activity_id) references public.social_activities (household_id, id) on delete cascade,
  foreign key (household_id, contact_id) references public.family_contacts (household_id, id) on delete cascade,
  unique (social_activity_id, contact_id)
);

create table if not exists public.important_dates (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  contact_id       uuid,
  title            text not null check (length(btrim(title)) > 0),
  date             date not null,
  date_type        text not null default 'other' check (date_type in ('birthday', 'anniversary', 'family', 'religious', 'other')),
  recurring_yearly boolean not null default false,
  notes            text,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (household_id, contact_id) references public.family_contacts (household_id, id) on delete set null (contact_id)
);
create index if not exists important_dates_date_idx on public.important_dates (household_id, date);

call private.apply_household_rls('public.family_contacts');
call private.apply_household_rls('public.social_activities');
call private.apply_household_rls('public.social_activity_contacts');
call private.apply_household_rls('public.important_dates');
call private.apply_updated_at('public.family_contacts');
call private.apply_updated_at('public.social_activities');
call private.apply_updated_at('public.important_dates');
