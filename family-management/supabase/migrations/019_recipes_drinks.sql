-- =============================================================================
-- 019_recipes_drinks.sql — Menambah kategori 'drink' (minuman) pada resep. Idempotent.
-- Prasyarat: 018.
-- =============================================================================
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.recipes'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%meal_type%'
  loop
    execute format('alter table public.recipes drop constraint %I', c);
  end loop;
  alter table public.recipes add constraint recipes_meal_type_check check (meal_type in ('breakfast', 'lunch', 'dinner', 'drink'));
end $$;
