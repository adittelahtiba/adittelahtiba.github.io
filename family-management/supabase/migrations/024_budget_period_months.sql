-- =============================================================================
-- 024_budget_period_months.sql — Periode anggaran "per N bulan" (mis. 2 bulan, 3 bulan sekali). Idempotent.
-- Prasyarat: 003, 023. period_type = 'months' wajib memakai period_months (2–120); tipe lain harus NULL.
-- Ekuivalen per bulan di UI = total ÷ period_months.
-- =============================================================================
alter table public.budgets add column if not exists period_months integer;

do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.budgets'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) like '%period_type%' or pg_get_constraintdef(oid) like '%period_months%')
  loop
    execute format('alter table public.budgets drop constraint %I', c);
  end loop;
  alter table public.budgets add constraint budgets_period_type_check
    check (period_type in ('weekly', 'monthly', 'yearly', 'months'));
  alter table public.budgets add constraint budgets_period_months_check
    check ((period_type = 'months' and coalesce(period_months between 2 and 120, false)) or (period_type <> 'months' and period_months is null));
end $$;
