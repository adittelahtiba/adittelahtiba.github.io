-- 024_budget_period_months.test.sql — Uji periode anggaran per N bulan. Di-ROLLBACK.
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'test-a@example.invalid'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'test-b@example.invalid'),
  ('cccccccc-0000-0000-0000-000000000003', 'test-c@example.invalid');
insert into public.households (id, name) values
  ('11111111-0000-0000-0000-000000000001', 'TEST H1'),
  ('22222222-0000-0000-0000-000000000002', 'TEST H2');
insert into public.household_members (household_id, user_id, role) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'husband'),
  ('11111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'wife'),
  ('22222222-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'husband');
do $$
declare r record;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.budgets (name, period_type, period_months, start_date, end_date) values ('Per 3 bulan', 'months', 3, date '2026-12-01', date '2027-02-28');
  insert into public.budgets (name, period_type, start_date, end_date) values ('Bulanan', 'monthly', date '2026-12-01', date '2026-12-31');
  select * into r from public.budgets where name = 'Per 3 bulan'; assert r.period_months = 3, 'BM1a gagal';
  raise notice 'PASS BM1: periode per N bulan tersimpan';
  begin insert into public.budgets (name, period_type, start_date, end_date) values ('X', 'months', date '2026-12-01', date '2027-02-28'); raise exception 'BM2a gagal: months tanpa jumlah'; exception when check_violation then null; end;
  begin insert into public.budgets (name, period_type, period_months, start_date, end_date) values ('X', 'months', 1, date '2026-12-01', date '2027-02-28'); raise exception 'BM2b gagal: 1 bulan'; exception when check_violation then null; end;
  begin insert into public.budgets (name, period_type, period_months, start_date, end_date) values ('X', 'months', 121, date '2026-12-01', date '2027-02-28'); raise exception 'BM2c gagal: 121 bulan'; exception when check_violation then null; end;
  begin insert into public.budgets (name, period_type, period_months, start_date, end_date) values ('X', 'monthly', 3, date '2026-12-01', date '2026-12-31'); raise exception 'BM2d gagal: monthly dengan jumlah'; exception when check_violation then null; end;
  begin insert into public.budgets (name, period_type, start_date, end_date) values ('X', 'quarterly', date '2026-12-01', date '2026-12-31'); raise exception 'BM2e gagal: tipe tak dikenal'; exception when check_violation then null; end;
  raise notice 'PASS BM2: constraint';
  reset role;
end $$;
rollback;
