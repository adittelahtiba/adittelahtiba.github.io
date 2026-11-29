-- 010_spiritual.test.sql — Uji modul Spiritual. Di-ROLLBACK.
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
insert into public.spiritual_goals (id, household_id, title, target_value, created_by) values
  ('b9b9b9b9-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Target H2', 10, 'cccccccc-0000-0000-0000-000000000003');

-- SP1: default household, isolasi, dibagikan ke pasangan
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.spiritual_activities (activity_name, category, duration_minutes) values ('Tilawah', 'tilawah', 30);
  insert into public.spiritual_goals (id, title, goal_type, target_value, current_value)
    values ('b1b1b1b1-0000-0000-0000-000000000001', 'Khatam Al-Quran', 'pages', 604, 999);
  select count(*) into n from public.spiritual_goals where id = 'b1b1b1b1-0000-0000-0000-000000000001' and current_value = 0;
  assert n = 1, 'SP1a gagal: current_value awal harus 0';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.spiritual_activities; assert n = 1, 'SP1b gagal: pasangan tidak melihat aktivitas';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.v_spiritual_goal_progress where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'SP1c gagal';
  reset role;
  raise notice 'PASS SP1: default, isolasi, shared';
end $$;

-- SP2: progres menghitung ulang capaian & status
do $$
declare v numeric; s text; p numeric;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.spiritual_goal_progress (id, goal_id, amount) values ('d1d1d1d1-0000-0000-0000-000000000001', 'b1b1b1b1-0000-0000-0000-000000000001', 302);
  select current_value, status into v, s from public.spiritual_goals where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  assert v = 302 and s = 'active', 'SP2a gagal: ' || v || '/' || s;
  select progress_pct into p from public.v_spiritual_goal_progress where goal_id = 'b1b1b1b1-0000-0000-0000-000000000001';
  assert p = 50.0, 'SP2b gagal: pct ' || p;
  insert into public.spiritual_goal_progress (goal_id, amount) values ('b1b1b1b1-0000-0000-0000-000000000001', 302);
  select current_value, status into v, s from public.spiritual_goals where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  assert v = 604 and s = 'completed', 'SP2c gagal: otomatis selesai ' || v || '/' || s;
  delete from public.spiritual_goal_progress where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  select current_value, status into v, s from public.spiritual_goals where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  assert v = 302 and s = 'active', 'SP2d gagal: hapus progres harus menurunkan & membuka lagi ' || v || '/' || s;
  reset role;
  raise notice 'PASS SP2: recalc dari riwayat';
end $$;

-- SP3: current_value tidak bisa diubah langsung; validasi; lintas household
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin
    update public.spiritual_goals set current_value = 1 where id = 'b1b1b1b1-0000-0000-0000-000000000001';
    raise exception 'SP3a gagal: ubah current_value langsung diterima';
  exception when check_violation then null; end;
  update public.spiritual_goals set title = 'Khatam 2026' where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  begin
    insert into public.spiritual_goal_progress (goal_id, amount) values ('b1b1b1b1-0000-0000-0000-000000000001', 0);
    raise exception 'SP3b gagal: amount 0 diterima';
  exception when check_violation then null; end;
  begin
    insert into public.spiritual_goal_progress (goal_id, amount) values ('b9b9b9b9-0000-0000-0000-000000000009', 1);
    raise exception 'SP3c gagal: progres ke target household lain diterima';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.spiritual_goals (title, period_start, period_end) values ('X', date '2026-12-10', date '2026-12-01');
    raise exception 'SP3d gagal: periode terbalik diterima';
  exception when check_violation then null; end;
  begin
    insert into public.spiritual_activities (activity_name, status) values ('X', 'bogus');
    raise exception 'SP3e gagal: status invalid diterima';
  exception when check_violation then null; end;
  reset role;
  raise notice 'PASS SP3: guard & validasi';
end $$;

-- SP4: cascade hapus & anon ditolak
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  delete from public.spiritual_goals where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  select count(*) into n from public.spiritual_goal_progress; assert n = 0, 'SP4a gagal: progres tidak ikut terhapus';
  reset role;
  set local role anon;
  begin
    perform 1 from public.spiritual_goals;
    raise exception 'SP4b gagal: anon bisa membaca';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS SP4: cascade & anon';
end $$;

rollback;
