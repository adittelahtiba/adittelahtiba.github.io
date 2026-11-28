-- =============================================================================
-- 005_household.test.sql — Uji modul Household. Jalankan di database DEVELOPMENT.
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

insert into public.assets (id, household_id, name, created_by) values
  ('a5a5a5a5-0000-0000-0000-000000000005', '22222222-0000-0000-0000-000000000002', 'Aset H2', 'cccccccc-0000-0000-0000-000000000003');
insert into public.grocery_lists (id, household_id, name, created_by) values
  ('9a9a9a9a-0000-0000-0000-00000000000a', '22222222-0000-0000-0000-000000000002', 'Daftar H2', 'cccccccc-0000-0000-0000-000000000003');
insert into public.purchase_requests (id, household_id, title, created_by) values
  ('d1d1d1d1-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'Kulkas', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('d9d9d9d9-0000-0000-0000-000000000009', '11111111-0000-0000-0000-000000000001', 'Mesin cuci', 'aaaaaaaa-0000-0000-0000-000000000001');

-- H1: default household, isolasi, pasangan melihat data yang sama
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.household_tasks (title, priority) values ('Bersihkan kulkas', 'high');
  insert into public.assets (name, condition) values ('Kulkas', 'good');
  insert into public.grocery_lists (name) values ('Belanja mingguan');
  select count(*) into n from public.assets;         assert n = 1, 'H1a gagal: A harus melihat 1 aset, dapat ' || n;
  select count(*) into n from public.grocery_lists;  assert n = 1, 'H1b gagal: A tidak boleh melihat daftar H2';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.household_tasks; assert n = 1, 'H1c gagal: pasangan tidak melihat tugas';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.household_tasks;  assert n = 0, 'H1d gagal: orang luar melihat tugas H1';
  select count(*) into n from public.assets where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'H1e gagal';
  reset role;
  raise notice 'PASS H1: default, isolasi, shared antar pasangan';
end $$;

-- H2: integritas relasi
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin
    insert into public.grocery_items (grocery_list_id, name) values ('9a9a9a9a-0000-0000-0000-00000000000a', 'Beras');
    raise exception 'H2a gagal: item ke daftar household lain diterima';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.maintenance_schedules (asset_id, title, scheduled_date)
    values ('a5a5a5a5-0000-0000-0000-000000000005', 'Servis', current_date);
    raise exception 'H2b gagal: perawatan ke aset household lain diterima';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.household_tasks (title, start_date, due_date) values ('X', date '2026-12-10', date '2026-12-01');
    raise exception 'H2c gagal: due_date < start_date diterima';
  exception when check_violation then null; end;
  begin
    insert into public.assets (name, condition) values ('Y', 'rusak');
    raise exception 'H2d gagal: condition tidak valid diterima';
  exception when check_violation then null; end;
  reset role;
  raise notice 'PASS H2: FK komposit & constraint';
end $$;

-- H3: completed_at konsisten dengan status
do $$
declare c timestamptz;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  update public.household_tasks set status = 'done' where title = 'Bersihkan kulkas';
  select completed_at into c from public.household_tasks where title = 'Bersihkan kulkas';
  assert c is not null, 'H3a gagal: completed_at tidak terisi';
  update public.household_tasks set status = 'todo' where title = 'Bersihkan kulkas';
  select completed_at into c from public.household_tasks where title = 'Bersihkan kulkas';
  assert c is null, 'H3b gagal: completed_at tidak dikosongkan';
  reset role;
  raise notice 'PASS H3: completed_at konsisten';
end $$;

-- H4: RPC selesaikan tugas (tidak berulang & berulang)
do $$
declare r public.household_tasks; n int; nd date; ns date;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;

  insert into public.household_tasks (id, title, recurrence) values ('7a7a7a7a-0000-0000-0000-000000000001', 'Sekali', 'none');
  r := public.complete_household_task('7a7a7a7a-0000-0000-0000-000000000001');
  assert r.status = 'done', 'H4a gagal';
  select count(*) into n from public.household_tasks where title = 'Sekali';
  assert n = 1, 'H4b gagal: tugas tidak berulang membuat duplikat';

  -- mingguan, tenggat 3 minggu lalu => tugas berikutnya harus >= hari ini
  insert into public.household_tasks (id, title, recurrence, start_date, due_date, assigned_to)
  values ('7b7b7b7b-0000-0000-0000-000000000002', 'Ganti sprei', 'weekly', current_date - 23, current_date - 21, 'bbbbbbbb-0000-0000-0000-000000000002');
  r := public.complete_household_task('7b7b7b7b-0000-0000-0000-000000000002');
  select due_date, start_date into nd, ns from public.household_tasks where title = 'Ganti sprei' and status = 'todo';
  assert nd >= current_date and nd < current_date + 7, 'H4c gagal: tenggat berikutnya = ' || nd;
  assert nd - ns = 2, 'H4d gagal: rentang start-due tidak dipertahankan';
  select count(*) into n from public.household_tasks where title = 'Ganti sprei' and assigned_to = 'bbbbbbbb-0000-0000-0000-000000000002';
  assert n = 2, 'H4e gagal: penugasan tidak terbawa';

  begin
    perform public.complete_household_task('7a7a7a7a-0000-0000-0000-000000000001');
    raise exception 'H4f gagal: selesai dua kali diterima';
  exception when sqlstate 'P0001' then null; end;
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform public.complete_household_task('7b7b7b7b-0000-0000-0000-000000000002');
    raise exception 'H4g gagal: orang luar dapat menyelesaikan tugas H1';
  exception when sqlstate 'P0002' then null; end;
  reset role;
  raise notice 'PASS H4: RPC selesaikan tugas';
end $$;

-- H5: aset ↔ permintaan pembelian
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.assets (id, name, purchase_request_id) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'Kulkas baru', 'd1d1d1d1-0000-0000-0000-000000000001');
  begin
    insert into public.assets (name, purchase_request_id) values ('Duplikat', 'd1d1d1d1-0000-0000-0000-000000000001');
    raise exception 'H5a gagal: dua aset untuk satu permintaan diterima';
  exception when unique_violation then null; end;

  delete from public.purchase_requests where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  select count(*) into n from public.assets where id = 'a1a1a1a1-0000-0000-0000-0000000000a1' and purchase_request_id is null;
  assert n = 1, 'H5b gagal: aset hilang/tautan tidak di-NULL-kan saat permintaan dihapus';

  -- hapus aset: perawatan tetap ada dengan asset_id NULL
  insert into public.maintenance_schedules (id, asset_id, title, scheduled_date)
  values ('6a6a6a6a-0000-0000-0000-000000000006', 'a1a1a1a1-0000-0000-0000-0000000000a1', 'Servis kulkas', current_date + 30);
  delete from public.assets where id = 'a1a1a1a1-0000-0000-0000-0000000000a1';
  select count(*) into n from public.maintenance_schedules where id = '6a6a6a6a-0000-0000-0000-000000000006' and asset_id is null;
  assert n = 1, 'H5c gagal: jadwal perawatan hilang/tautan tidak di-NULL-kan';
  reset role;
  raise notice 'PASS H5: aset-permintaan-perawatan';
end $$;

-- H6: belanja & view ringkasan
do $$
declare s record; lid uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  select id into lid from public.grocery_lists where name = 'Belanja mingguan';
  insert into public.grocery_items (grocery_list_id, name, quantity, estimated_price, is_purchased) values
    (lid, 'Beras', 2, 65000, true), (lid, 'Telur', 1, 30000, false);
  select * into s from public.v_grocery_list_summary where grocery_list_id = lid;
  assert s.item_count = 2 and s.purchased_count = 1 and s.estimated_total = 160000, 'H6a gagal: ringkasan salah';

  delete from public.grocery_lists where id = lid;
  assert (select count(*) from public.grocery_items) = 0, 'H6b gagal: item tidak ikut terhapus';
  reset role;
  raise notice 'PASS H6: belanja & view';
end $$;

-- H7: anon tertutup
do $$
begin
  set local role anon;
  begin perform 1 from public.household_tasks; raise exception 'H7a gagal';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.v_grocery_list_summary; raise exception 'H7b gagal';
  exception when insufficient_privilege then null; end;
  begin perform public.complete_household_task(gen_random_uuid()); raise exception 'H7c gagal';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS H7: anon ditolak';
end $$;

rollback;
