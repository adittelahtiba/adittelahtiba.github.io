-- 007_schedule.test.sql — Uji modul Time & Schedule. Di-ROLLBACK.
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
insert into public.family_events (id, household_id, title, start_at, created_by) values
  ('e9e9e9e9-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Acara H2', now(), 'cccccccc-0000-0000-0000-000000000003');
insert into public.family_goals (id, household_id, title, created_by) values
  ('b9b9b9b9-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Target H2', 'cccccccc-0000-0000-0000-000000000003');

do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.family_events (id, title, start_at, end_at) values
    ('e1e1e1e1-0000-0000-0000-000000000001', 'Kondangan', timestamptz '2026-12-05 10:00+07', timestamptz '2026-12-05 13:00+07');
  insert into public.family_goals (id, title, target_type, target_value, current_value)
    values ('b1b1b1b1-0000-0000-0000-000000000001', 'Dana Umroh', 'amount', 50000000, 12500000);
  select count(*) into n from public.family_events; assert n = 1, 'S1a gagal: A melihat ' || n || ' acara';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.family_goals; assert n = 1, 'S1b gagal: pasangan tidak melihat target';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.family_events where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'S1c gagal';
  select count(*) into n from public.v_family_goal_progress where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'S1d gagal';
  reset role;
  raise notice 'PASS S1: default, isolasi, shared';
end $$;

do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin
    insert into public.family_events (title, start_at, end_at) values ('X', timestamptz '2026-12-05 10:00+07', timestamptz '2026-12-05 09:00+07');
    raise exception 'S2a gagal: end_at < start_at diterima';
  exception when check_violation then null; end;
  begin
    insert into public.event_participants (event_id, participant_name) values ('e9e9e9e9-0000-0000-0000-000000000009', 'Budi');
    raise exception 'S2b gagal: peserta ke acara household lain diterima';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.future_milestones (title, family_goal_id) values ('M', 'b9b9b9b9-0000-0000-0000-000000000009');
    raise exception 'S2c gagal: milestone ke target household lain diterima';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.event_participants (event_id) values ('e1e1e1e1-0000-0000-0000-000000000001');
    raise exception 'S2d gagal: peserta tanpa identitas diterima';
  exception when check_violation then null; end;
  begin
    insert into public.family_goals (title, target_value) values ('Z', 0);
    raise exception 'S2e gagal: target_value 0 diterima';
  exception when check_violation then null; end;
  reset role;
  raise notice 'PASS S2: constraint & FK komposit';
end $$;

do $$
declare p numeric; n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;

  insert into public.event_participants (event_id, profile_user_id, attendance_status) values
    ('e1e1e1e1-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'attending');
  insert into public.event_participants (event_id, participant_name) values ('e1e1e1e1-0000-0000-0000-000000000001', 'Ibu Mertua');
  begin
    insert into public.event_participants (event_id, profile_user_id) values ('e1e1e1e1-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002');
    raise exception 'S3a gagal: anggota dobel di satu acara diterima';
  exception when unique_violation then null; end;

  select progress_pct into p from public.v_family_goal_progress where goal_id = 'b1b1b1b1-0000-0000-0000-000000000001';
  assert p = 25.0, 'S3b gagal: progres = ' || p;
  update public.family_goals set current_value = 80000000 where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  select progress_pct into p from public.v_family_goal_progress where goal_id = 'b1b1b1b1-0000-0000-0000-000000000001';
  assert p = 100.0, 'S3c gagal: progres tidak dibatasi 100';

  -- hapus acara => peserta ikut terhapus
  delete from public.family_events where id = 'e1e1e1e1-0000-0000-0000-000000000001';
  select count(*) into n from public.event_participants; assert n = 0, 'S3d gagal: peserta tidak ikut terhapus';

  -- hapus target => milestone tetap, tautan di-NULL-kan
  insert into public.future_milestones (id, title, family_goal_id) values ('f1f1f1f1-0000-0000-0000-000000000001', 'Daftar umroh', 'b1b1b1b1-0000-0000-0000-000000000001');
  delete from public.family_goals where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  select count(*) into n from public.future_milestones where id = 'f1f1f1f1-0000-0000-0000-000000000001' and family_goal_id is null;
  assert n = 1, 'S3e gagal: milestone hilang/tautan tidak di-NULL-kan';
  reset role;
  raise notice 'PASS S3: peserta, progres, penghapusan aman';
end $$;

do $$
begin
  set local role anon;
  begin perform 1 from public.family_events; raise exception 'S4a gagal'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.v_family_goal_progress; raise exception 'S4b gagal'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS S4: anon ditolak';
end $$;

rollback;
