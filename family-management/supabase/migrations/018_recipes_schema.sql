-- =============================================================================
-- 018_recipes_schema.sql — Menu Resep (sarapan / makan siang / makan malam). Idempotent.
-- Prasyarat: 001–017. Bahan & langkah disimpan sebagai teks, satu item per baris.
-- =============================================================================

create table if not exists public.recipes (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  title         text not null check (length(btrim(title)) > 0),
  meal_type     text not null default 'breakfast' check (meal_type in ('breakfast', 'lunch', 'dinner')),
  description   text,
  ingredients   text,
  steps         text,
  prep_minutes  integer not null default 0 check (prep_minutes between 0 and 1440),
  cook_minutes  integer not null default 0 check (cook_minutes between 0 and 1440),
  servings      integer not null default 2 check (servings between 1 and 100),
  difficulty    text not null default 'easy' check (difficulty in ('easy', 'medium', 'hard')),
  tags          text[] not null default '{}',
  rating        integer check (rating is null or rating between 1 and 5),
  is_favorite   boolean not null default false,
  source_url    text check (source_url is null or source_url ~* '^https?://'),
  notes         text,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (household_id, id)
);

create unique index if not exists recipes_household_title_uq on public.recipes (household_id, lower(btrim(title)));
create index if not exists recipes_household_meal_idx on public.recipes (household_id, meal_type);

call private.apply_household_rls('public.recipes');
call private.apply_updated_at('public.recipes');
