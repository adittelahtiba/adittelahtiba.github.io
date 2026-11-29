-- 015_asset_future.test.sql — Uji Asset & Future. Di-ROLLBACK.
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
insert into public.investments (id, household_id, name, created_by) values ('c9c9c9c9-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Inv H2', 'cccccccc-0000-0000-0000-000000000003');
do $$
declare n int; r record;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.investments (id, name, investment_type, initial_amount) values ('a1a1a1a1-0000-0000-0000-000000000001', 'Reksa Dana', 'mutual_fund', 10000000);
  insert into public.investment_transactions (investment_id, transaction_type, amount, transaction_date) values
    ('a1a1a1a1-0000-0000-0000-000000000001', 'deposit', 2000000, date '2026-02-01'),
    ('a1a1a1a1-0000-0000-0000-000000000001', 'withdrawal', 500000, date '2026-03-01'),
    ('a1a1a1a1-0000-0000-0000-000000000001', 'dividend', 100000, date '2026-04-01');
  insert into public.investment_valuations (investment_id, valuation_date, market_value) values
    ('a1a1a1a1-0000-0000-0000-000000000001', date '2026-05-01', 11000000),
    ('a1a1a1a1-0000-0000-0000-000000000001', date '2026-06-01', 12000000);
  select * into r from public.v_investment_summary where investment_id = 'a1a1a1a1-0000-0000-0000-000000000001';
  assert r.net_invested = 11500000, 'AF1a gagal: modal bersih ' || r.net_invested;
  assert r.dividends = 100000, 'AF1b gagal';
  assert r.latest_value = 12000000, 'AF1c gagal: nilai terakhir ' || r.latest_value;
  assert r.gain = 600000, 'AF1d gagal: keuntungan ' || r.gain;
  insert into public.investments (id, name) values ('a2a2a2a2-0000-0000-0000-000000000002', 'Tanpa valuasi');
  select * into r from public.v_investment_summary where investment_id = 'a2a2a2a2-0000-0000-0000-000000000002';
  assert r.gain is null and r.latest_value is null, 'AF1e gagal: tanpa valuasi harus null';
  reset role;
  raise notice 'PASS AF1: modal vs transaksi vs valuasi';
end $$;
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.v_investment_summary; assert n = 2, 'AF2a gagal: pasangan tidak melihat';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.v_investment_summary where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'AF2b gagal';
  begin insert into public.investment_valuations (investment_id, market_value) values ('a1a1a1a1-0000-0000-0000-000000000001', 1); raise exception 'AF2c gagal'; exception when foreign_key_violation then null; end;
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  begin insert into public.investment_transactions (investment_id, transaction_type, amount) values ('c9c9c9c9-0000-0000-0000-000000000009', 'deposit', 1); raise exception 'AF2d gagal: lintas household'; exception when foreign_key_violation then null; end;
  begin insert into public.investment_transactions (investment_id, transaction_type, amount) values ('a1a1a1a1-0000-0000-0000-000000000001', 'bonus', 1); raise exception 'AF2e gagal'; exception when check_violation then null; end;
  begin insert into public.investment_transactions (investment_id, transaction_type, amount) values ('a1a1a1a1-0000-0000-0000-000000000001', 'deposit', 0); raise exception 'AF2f gagal'; exception when check_violation then null; end;
  reset role;
  raise notice 'PASS AF2: isolasi & validasi';
end $$;
do $$
declare n int; gid uuid; aid uuid; r record;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.family_goals (id, title) values ('f1f1f1f1-0000-0000-0000-000000000001', 'Rumah');
  insert into public.future_plans (id, title, target_amount, current_amount, family_goal_id) values ('b1b1b1b1-0000-0000-0000-000000000001', 'DP Rumah', 200000000, 50000000, 'f1f1f1f1-0000-0000-0000-000000000001');
  select progress_pct into r from public.v_future_plan_progress where plan_id = 'b1b1b1b1-0000-0000-0000-000000000001'; assert r.progress_pct = 25.0, 'AF3a gagal';
  insert into public.assets (id, name) values ('d1d1d1d1-0000-0000-0000-000000000001', 'Motor');
  insert into public.asset_documents (document_name, asset_id, expiry_date) values ('STNK', 'd1d1d1d1-0000-0000-0000-000000000001', date '2027-01-01');
  delete from public.family_goals where id = 'f1f1f1f1-0000-0000-0000-000000000001';
  select family_goal_id into gid from public.future_plans where id = 'b1b1b1b1-0000-0000-0000-000000000001'; assert gid is null, 'AF3b gagal';
  delete from public.assets where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  select asset_id into aid from public.asset_documents where document_name = 'STNK'; assert aid is null, 'AF3c gagal';
  select count(*) into n from public.asset_documents; assert n = 1, 'AF3d gagal: dokumen ikut terhapus';
  delete from public.investments where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  select count(*) into n from public.investment_transactions; assert n = 0, 'AF3e gagal: cascade';
  reset role;
  set local role anon;
  begin perform 1 from public.investments; raise exception 'AF3f gagal: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS AF3: link opsional & cascade';
end $$;
rollback;
