-- 023_budget_allocations.test.sql — Uji alokasi per pemilik, kategori Tabungan, tautan transaksi/transfer. Di-ROLLBACK.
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
-- fixture household lain (tanpa RLS)
insert into public.transaction_categories (id, household_id, name, type) values ('c2c2c2c2-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000002', 'Makan H2', 'expense');
insert into public.budgets (id, household_id, name, period_type, start_date, end_date, status) values ('b2b2b2b2-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000002', 'B H2', 'monthly', date '2026-12-01', date '2026-12-31', 'active');
insert into public.budget_allocations (id, household_id, budget_id, category_id, allocated_amount) values ('a2a2a2a2-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000002', 'b2b2b2b2-0000-0000-0000-000000000001', 'c2c2c2c2-0000-0000-0000-000000000001', 1000000);

do $$
declare n int; r record; v numeric;
  adit uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; ryka uuid := 'bbbbbbbb-0000-0000-0000-000000000002';
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.accounts (id, name, account_type) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'BCA', 'bank'), ('a1a1a1a1-0000-0000-0000-0000000000a2', 'Tabungan', 'bank');
  insert into public.transaction_categories (id, name, type) values
    ('c1c1c1c1-0000-0000-0000-000000000001', 'Makan', 'expense'),
    ('c1c1c1c1-0000-0000-0000-000000000002', 'Gaji', 'income'),
    ('c1c1c1c1-0000-0000-0000-000000000003', 'Dana Liburan', 'saving'),
    ('c1c1c1c1-0000-0000-0000-000000000004', 'Transport', 'expense');
  insert into public.budgets (id, name, period_type, start_date, end_date, status) values ('b1b1b1b1-0000-0000-0000-000000000001', 'Des 2026', 'monthly', date '2026-12-01', date '2026-12-31', 'active');

  -- FA1: alokasi per pemilik
  insert into public.budget_allocations (id, budget_id, category_id, allocated_amount, owner_id) values
    ('a1a1a1a1-0000-0000-0000-000000000001', 'b1b1b1b1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 1000000, adit),
    ('a1a1a1a1-0000-0000-0000-000000000002', 'b1b1b1b1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 800000, ryka),
    ('a1a1a1a1-0000-0000-0000-000000000003', 'b1b1b1b1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 500000, null),
    ('a1a1a1a1-0000-0000-0000-000000000004', 'b1b1b1b1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000003', 2000000, null),
    ('a1a1a1a1-0000-0000-0000-000000000005', 'b1b1b1b1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000004', 300000, null);
  begin insert into public.budget_allocations (budget_id, category_id, allocated_amount, owner_id) values ('b1b1b1b1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 1, adit); raise exception 'FA1a gagal: duplikat pemilik'; exception when unique_violation then null; end;
  begin insert into public.budget_allocations (budget_id, category_id, allocated_amount) values ('b1b1b1b1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 1); raise exception 'FA1b gagal: duplikat Bersama'; exception when unique_violation then null; end;
  select sum(allocated_amount) into v from public.budget_allocations where owner_id = adit; assert v = 1000000, 'FA1c gagal';
  raise notice 'PASS FA1: alokasi per pemilik';

  -- FA2: kategori Tabungan, transaksi & transfer
  begin insert into public.transactions (account_id, transaction_type, amount, category_id) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 1000, 'c1c1c1c1-0000-0000-0000-000000000003'); raise exception 'FA2a gagal: tx pakai kategori tabungan'; exception when check_violation then null; end;
  begin insert into public.account_transfers (from_account_id, to_account_id, amount, category_id) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'a1a1a1a1-0000-0000-0000-0000000000a2', 1000, 'c1c1c1c1-0000-0000-0000-000000000001'); raise exception 'FA2b gagal: transfer kategori pengeluaran'; exception when check_violation then null; end;
  insert into public.account_transfers (from_account_id, to_account_id, amount, transfer_date, allocation_id) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'a1a1a1a1-0000-0000-0000-0000000000a2', 600000, date '2026-12-05', 'a1a1a1a1-0000-0000-0000-000000000004');
  select * into r from public.account_transfers where allocation_id = 'a1a1a1a1-0000-0000-0000-000000000004';
  assert r.category_id = 'c1c1c1c1-0000-0000-0000-000000000003', 'FA2c gagal: kategori tidak terisi dari alokasi';
  begin insert into public.account_transfers (from_account_id, to_account_id, amount, transfer_date, allocation_id) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'a1a1a1a1-0000-0000-0000-0000000000a2', 1, date '2027-01-05', 'a1a1a1a1-0000-0000-0000-000000000004'); raise exception 'FA2d gagal: di luar rentang'; exception when check_violation then null; end;
  begin insert into public.transactions (account_id, transaction_type, amount, category_id, allocation_id, transaction_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 1, 'c1c1c1c1-0000-0000-0000-000000000004', 'a1a1a1a1-0000-0000-0000-000000000001', date '2026-12-06'); raise exception 'FA2e gagal: kategori beda'; exception when check_violation then null; end;
  begin insert into public.transactions (account_id, transaction_type, amount, allocation_id, transaction_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'income', 1, 'a1a1a1a1-0000-0000-0000-000000000001', date '2026-12-06'); raise exception 'FA2f gagal: income pakai alokasi'; exception when check_violation then null; end;
  begin insert into public.transactions (account_id, transaction_type, amount, allocation_id, transaction_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 1, 'a1a1a1a1-0000-0000-0000-000000000001', date '2027-02-01'); raise exception 'FA2g gagal: di luar rentang'; exception when check_violation then null; end;
  insert into public.transactions (id, account_id, transaction_type, amount, allocation_id, transaction_date) values ('d1d1d1d1-0000-0000-0000-000000000001', 'a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 100000, 'a1a1a1a1-0000-0000-0000-000000000001', date '2026-12-06');
  select category_id into r from public.transactions where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  assert r.category_id = 'c1c1c1c1-0000-0000-0000-000000000001', 'FA2h gagal: kategori tx tidak terisi dari alokasi';
  raise notice 'PASS FA2: tabungan, validasi transaksi & transfer';

  -- FA3: "terpakai" per alokasi
  insert into public.transactions (account_id, transaction_type, amount, allocation_id, transaction_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 50000, 'a1a1a1a1-0000-0000-0000-000000000002', date '2026-12-07');
  insert into public.transactions (account_id, transaction_type, amount, category_id, transaction_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 7000, 'c1c1c1c1-0000-0000-0000-000000000001', date '2026-12-08');  -- tanpa tautan, kategori punya 3 alokasi
  insert into public.transactions (account_id, transaction_type, amount, category_id, transaction_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 25000, 'c1c1c1c1-0000-0000-0000-000000000004', date '2026-12-08'); -- tanpa tautan, kategori punya 1 alokasi
  select spent_amount into v from public.v_budget_progress where allocation_id = 'a1a1a1a1-0000-0000-0000-000000000001'; assert v = 100000, 'FA3a gagal: spent Adit ' || v;
  select spent_amount into v from public.v_budget_progress where allocation_id = 'a1a1a1a1-0000-0000-0000-000000000002'; assert v = 50000, 'FA3b gagal: spent Ryka ' || v;
  select spent_amount into v from public.v_budget_progress where allocation_id = 'a1a1a1a1-0000-0000-0000-000000000003'; assert v = 0, 'FA3c gagal: tidak boleh ikut dihitung (kategori multi-alokasi) ' || v;
  select spent_amount into v from public.v_budget_progress where allocation_id = 'a1a1a1a1-0000-0000-0000-000000000005'; assert v = 25000, 'FA3d gagal: perilaku lama (satu alokasi) ' || v;
  select spent_amount into v from public.v_budget_progress where allocation_id = 'a1a1a1a1-0000-0000-0000-000000000004'; assert v = 600000, 'FA3e gagal: transfer tabungan ' || v;
  select owner_id, period_type into r from public.v_budget_progress where allocation_id = 'a1a1a1a1-0000-0000-0000-000000000001'; assert r.owner_id = adit and r.period_type = 'monthly', 'FA3f gagal: kolom owner/period';
  -- transfer tidak masuk cashflow
  select total_expense into v from public.v_monthly_cashflow where month = date '2026-12-01'; assert v = 182000, 'FA3g gagal: cashflow ' || v;
  raise notice 'PASS FA3: terpakai per alokasi';

  -- FA4: isolasi household
  begin insert into public.transactions (account_id, transaction_type, amount, allocation_id, transaction_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'expense', 1, 'a2a2a2a2-0000-0000-0000-000000000001', date '2026-12-06'); raise exception 'FA4a gagal: alokasi household lain'; exception when foreign_key_violation or check_violation then null; end;
  select count(*) into n from public.v_budget_progress where household_id = '22222222-0000-0000-0000-000000000002'; assert n = 0, 'FA4b gagal: view bocor';
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  select count(*) into n from public.budget_allocations; assert n = 5, 'FA4c gagal: pasangan melihat alokasi bersama';
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  select count(*) into n from public.budget_allocations; assert n = 1, 'FA4d gagal: household lain';
  reset role;
  set local role anon;
  begin perform 1 from public.v_budget_progress; raise exception 'FA4e gagal: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS FA4: isolasi';

  -- FA5: hapus alokasi tidak menghapus transaksi
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  delete from public.budget_allocations where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  select * into r from public.transactions where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  assert found and r.allocation_id is null and r.household_id = '11111111-0000-0000-0000-000000000001', 'FA5a gagal: transaksi harus tetap ada';
  reset role;
  raise notice 'PASS FA5: hapus alokasi';
end $$;
rollback;
