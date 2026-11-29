-- 011_health.test.sql — Uji Health (privat per pemilik). Di-ROLLBACK.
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
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.health_activities (id, activity_type, duration_minutes) values ('a1a1a1a1-0000-0000-0000-000000000001', 'Jalan kaki', 30);
  insert into public.medication_records (name, dosage) values ('Vitamin D', '1000 IU');
  insert into public.health_records (title, record_type) values ('Hasil lab', 'lab_result');
  select count(*) into n from public.health_activities; assert n = 1, 'HL1a gagal';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.health_activities; assert n = 0, 'HL1b gagal: catatan privat terlihat pasangan';
  select count(*) into n from public.medication_records; assert n = 0, 'HL1c gagal';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.health_records; assert n = 0, 'HL1d gagal';
  reset role;
  raise notice 'PASS HL1: default privat';
end $$;

do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  update public.health_activities set is_shared = true where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.health_activities; assert n = 1, 'HL2a gagal: dibagikan tapi tidak terlihat';
  select count(*) into n from public.medication_records; assert n = 0, 'HL2b gagal: yang tidak dibagikan ikut terlihat';
  update public.health_activities set notes = 'hack' where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  get diagnostics n = row_count; assert n = 0, 'HL2c gagal: pasangan bisa mengubah';
  delete from public.health_activities where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  get diagnostics n = row_count; assert n = 0, 'HL2d gagal: pasangan bisa menghapus';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.health_activities; assert n = 0, 'HL2e gagal: household lain melihat';
  reset role;
  raise notice 'PASS HL2: berbagi eksplisit, tulis hanya pemilik';
end $$;

do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  begin
    insert into public.health_schedules (user_id, title, scheduled_at) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Palsu', now());
    raise exception 'HL3a gagal: insert atas nama pasangan diterima';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.health_schedules (title, scheduled_at, status) values ('X', now(), 'bogus');
    raise exception 'HL3b gagal: status invalid';
  exception when check_violation then null; end;
  begin
    insert into public.medication_records (name, start_date, end_date) values ('Z', date '2026-12-10', date '2026-12-01');
    raise exception 'HL3c gagal: periode terbalik';
  exception when check_violation then null; end;
  reset role;
  set local role anon;
  begin
    perform 1 from public.health_records;
    raise exception 'HL3d gagal: anon membaca';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS HL3: validasi & anon';
end $$;
rollback;
