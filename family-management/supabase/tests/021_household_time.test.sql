-- 021_household_time.test.sql — Uji jam pada tugas & perawatan. Di-ROLLBACK.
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
declare n int; r record;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.household_tasks (id, title, due_date, due_time, recurrence) values ('a1a1a1a1-0000-0000-0000-000000000001', 'Siram tanaman', current_date, time '07:30', 'daily');
  select * into r from public.household_tasks where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  assert r.due_time = time '07:30', 'HT1a gagal: jam tersimpan';
  perform public.complete_household_task('a1a1a1a1-0000-0000-0000-000000000001');
  select * into r from public.household_tasks where title = 'Siram tanaman' and status = 'todo';
  assert found and r.due_time = time '07:30', 'HT1b gagal: jam tidak disalin ke tugas berikutnya';
  raise notice 'PASS HT1: jam tersimpan & ikut berulang';

  begin insert into public.household_tasks (title, due_time) values ('Tanpa tanggal', time '08:00'); raise exception 'HT2a gagal'; exception when check_violation then null; end;
  insert into public.household_tasks (title) values ('Tanpa jam');
  select * into r from public.household_tasks where title = 'Tanpa jam'; assert r.due_time is null, 'HT2b gagal: jam opsional';
  raise notice 'PASS HT2: jam butuh tanggal, tanpa jam tetap valid';

  insert into public.maintenance_schedules (title, scheduled_date, scheduled_time) values ('Servis AC', current_date, time '14:00');
  select * into r from public.maintenance_schedules where title = 'Servis AC'; assert r.scheduled_time = time '14:00', 'HT3 gagal';
  raise notice 'PASS HT3: jam perawatan';
  reset role;
end $$;
rollback;
