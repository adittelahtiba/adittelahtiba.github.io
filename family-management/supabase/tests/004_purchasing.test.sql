-- =============================================================================
-- 004_purchasing.test.sql — Uji modul Purchasing. Jalankan di database DEVELOPMENT.
-- Fixture di-ROLLBACK di akhir.
-- =============================================================================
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

insert into public.accounts (id, household_id, name, account_type, initial_balance, created_by) values
  ('a1a1a1a1-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'BCA', 'bank', 10000000, 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('c2c2c2c2-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'Rek H2', 'bank', 0, 'cccccccc-0000-0000-0000-000000000003');
insert into public.transaction_categories (id, household_id, name, type, created_by) values
  ('e2e2e2e2-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'Rumah Tangga', 'expense', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('e1e1e1e1-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'Gaji', 'income', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.purchase_requests (id, household_id, title, requested_by, created_by) values
  ('d2d2d2d2-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'Barang H2', 'cccccccc-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000003');

-- P1: default, isolasi, timestamp status
do $$
declare n int; v_appr timestamptz;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;

  insert into public.purchase_requests (id, title, category_id, estimated_price, priority, urgency)
  values ('d1d1d1d1-0000-0000-0000-000000000001', 'Kulkas', 'e2e2e2e2-0000-0000-0000-000000000002', 4000000, 'critical', 'immediate');
  select count(*) into n from public.purchase_requests;
  assert n = 1, 'P1a gagal: A harus melihat 1 permintaan, dapat ' || n;

  update public.purchase_requests set status = 'approved' where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  select approved_at into v_appr from public.purchase_requests where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  assert v_appr is not null, 'P1b gagal: approved_at tidak terisi otomatis';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.purchase_requests;
  assert n = 1, 'P1c gagal: pasangan B harus melihat 1 permintaan';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.purchase_requests where household_id = '11111111-0000-0000-0000-000000000001';
  assert n = 0, 'P1d gagal: orang luar melihat permintaan H1';
  reset role;
  raise notice 'PASS P1: default, isolasi, timestamp status';
end $$;

-- P2: integritas relasi
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;

  begin  -- alternatif ke permintaan household lain
    insert into public.purchase_alternatives (purchase_request_id, product_name)
    values ('d2d2d2d2-0000-0000-0000-000000000002', 'X');
    raise exception 'P2a gagal: alternatif ke permintaan household lain diterima';
  exception when foreign_key_violation then null;
  end;
  begin  -- item ke permintaan household lain
    insert into public.purchase_items (purchase_request_id, item_name)
    values ('d2d2d2d2-0000-0000-0000-000000000002', 'X');
    raise exception 'P2b gagal: item ke permintaan household lain diterima';
  exception when foreign_key_violation then null;
  end;
  begin  -- prioritas tidak valid
    insert into public.purchase_requests (title, priority) values ('Y', 'urgent');
    raise exception 'P2c gagal: priority tidak valid diterima';
  exception when check_violation then null;
  end;
  begin  -- URL tidak valid
    insert into public.purchase_alternatives (purchase_request_id, product_name, product_url)
    values ('d1d1d1d1-0000-0000-0000-000000000001', 'Z', 'javascript:alert(1)');
    raise exception 'P2d gagal: URL non-http diterima';
  exception when check_violation then null;
  end;
  reset role;
  raise notice 'PASS P2: FK komposit & constraint';
end $$;

-- P3: hanya satu alternatif terpilih
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.purchase_alternatives (purchase_request_id, product_name, price, is_selected)
  values ('d1d1d1d1-0000-0000-0000-000000000001', 'Kulkas A', 4000000, true);
  begin
    insert into public.purchase_alternatives (purchase_request_id, product_name, price, is_selected)
    values ('d1d1d1d1-0000-0000-0000-000000000001', 'Kulkas B', 3900000, true);
    raise exception 'P3 gagal: dua alternatif terpilih diterima';
  exception when unique_violation then null;
  end;
  reset role;
  raise notice 'PASS P3: satu alternatif terpilih';
end $$;

-- P4: RPC tandai dibeli membuat transaksi dan menautkan keduanya
do $$
declare r public.purchase_requests; bal numeric; n int; v_pr uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;

  r := public.mark_purchase_purchased('d1d1d1d1-0000-0000-0000-000000000001', 3900000, date '2026-11-20', 'a1a1a1a1-0000-0000-0000-000000000001');
  assert r.status = 'purchased' and r.actual_price = 3900000 and r.transaction_id is not null, 'P4a gagal: status/tautan salah';

  select current_balance into bal from public.v_account_balances where account_id = 'a1a1a1a1-0000-0000-0000-000000000001';
  assert bal = 10000000 - 3900000, 'P4b gagal: saldo = ' || bal;

  select purchase_request_id into v_pr from public.transactions where id = r.transaction_id;
  assert v_pr = r.id, 'P4c gagal: transactions.purchase_request_id tidak terisi';
  select count(*) into n from public.transactions where description = 'Kulkas' and category_id = 'e2e2e2e2-0000-0000-0000-000000000002';
  assert n = 1, 'P4d gagal: kategori permintaan tidak terbawa ke transaksi';

  begin  -- ditandai dua kali
    perform public.mark_purchase_purchased('d1d1d1d1-0000-0000-0000-000000000001', 100, current_date, 'a1a1a1a1-0000-0000-0000-000000000001');
    raise exception 'P4e gagal: pembelian ganda diterima';
  exception when sqlstate 'P0001' then null;
  end;
  begin  -- harga tidak valid
    perform public.mark_purchase_purchased('d1d1d1d1-0000-0000-0000-000000000001', 0);
    raise exception 'P4f gagal: harga 0 diterima';
  exception when check_violation then null;
  end;
  begin  -- permintaan household lain tidak terlihat
    perform public.mark_purchase_purchased('d2d2d2d2-0000-0000-0000-000000000002', 100);
    raise exception 'P4g gagal: permintaan household lain dapat diproses';
  exception when sqlstate 'P0002' then null;
  end;
  reset role;
  raise notice 'PASS P4: RPC tandai dibeli atomik';
end $$;

-- P5: rollback atomik — akun salah => status tidak berubah
do $$
declare st text;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.purchase_requests (id, title) values ('d3d3d3d3-0000-0000-0000-000000000003', 'Meja');
  begin
    perform public.mark_purchase_purchased('d3d3d3d3-0000-0000-0000-000000000003', 500000, current_date, 'c2c2c2c2-0000-0000-0000-000000000002');
    raise exception 'P5a gagal: akun household lain diterima';
  exception when foreign_key_violation then null;
  end;
  select status into st from public.purchase_requests where id = 'd3d3d3d3-0000-0000-0000-000000000003';
  assert st = 'requested', 'P5b gagal: status berubah padahal transaksi gagal (' || st || ')';
  begin  -- kategori income untuk pembelian ditolak
    perform public.mark_purchase_purchased('d3d3d3d3-0000-0000-0000-000000000003', 500000, current_date, 'a1a1a1a1-0000-0000-0000-000000000001', 'e1e1e1e1-0000-0000-0000-000000000001');
    raise exception 'P5c gagal: kategori income diterima';
  exception when check_violation then null;
  end;
  reset role;
  raise notice 'PASS P5: kegagalan tidak meninggalkan data setengah jadi';
end $$;

-- P6: hapus transaksi / permintaan tidak memblokir pihak lain (tautan di-NULL-kan)
do $$
declare tx uuid; n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  select transaction_id into tx from public.purchase_requests where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  delete from public.transactions where id = tx;
  select count(*) into n from public.purchase_requests where id = 'd1d1d1d1-0000-0000-0000-000000000001' and transaction_id is null and status = 'purchased';
  assert n = 1, 'P6a gagal: tautan transaksi tidak di-NULL-kan';

  delete from public.purchase_requests where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  select count(*) into n from public.purchase_alternatives where purchase_request_id = 'd1d1d1d1-0000-0000-0000-000000000001';
  assert n = 0, 'P6b gagal: alternatif tidak ikut terhapus';
  reset role;
  raise notice 'PASS P6: penghapusan aman & cascade anak';
end $$;

-- P7: anon tertutup
do $$
begin
  set local role anon;
  begin perform 1 from public.purchase_requests; raise exception 'P7a gagal';
  exception when insufficient_privilege then null; end;
  begin perform public.mark_purchase_purchased(gen_random_uuid(), 1); raise exception 'P7b gagal';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS P7: anon ditolak';
end $$;

rollback;
