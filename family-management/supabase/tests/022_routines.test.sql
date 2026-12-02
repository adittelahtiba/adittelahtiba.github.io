-- 022_routines.test.sql — Uji Rutinitas pribadi. Di-ROLLBACK.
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
declare n int; rid uuid; today date := (now() at time zone 'Asia/Jakarta')::date;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.routines (id, title, category, start_date, repeat_every_days, time_of_day)
    values ('a1a1a1a1-0000-0000-0000-000000000001', 'Leg Day', 'leg_day', today - 8, 4, time '06:00');
  select count(*) into n from public.routines; assert n = 1, 'RT1a gagal';
  assert private.routine_occurs_on(today - 8, 4, null, today), 'RT1b gagal: hari ini harus jadwal (selisih 8)';
  assert not private.routine_occurs_on(today - 8, 4, null, today + 1), 'RT1c gagal';
  assert not private.routine_occurs_on(today - 8, 4, null, today - 9), 'RT1d gagal: sebelum mulai';
  assert not private.routine_occurs_on(today - 8, 4, today - 1, today), 'RT1e gagal: lewat tanggal selesai';
  raise notice 'PASS RT1: rumus jadwal';

  begin insert into public.routines (title, repeat_every_days) values ('X', 0); raise exception 'RT2a gagal'; exception when check_violation then null; end;
  begin insert into public.routines (title, repeat_every_days) values ('X', 366); raise exception 'RT2b gagal'; exception when check_violation then null; end;
  begin insert into public.routines (title, category) values ('X', 'yoga'); raise exception 'RT2c gagal'; exception when check_violation then null; end;
  begin insert into public.routines (title, start_date, end_date) values ('X', today, today - 1); raise exception 'RT2d gagal'; exception when check_violation then null; end;
  begin insert into public.routines (title, is_shared) values ('X', true); raise exception 'RT2e gagal: tidak boleh dibagikan'; exception when check_violation then null; end;
  begin insert into public.routines (title) values ('  '); raise exception 'RT2f gagal'; exception when check_violation then null; end;
  raise notice 'PASS RT2: constraint';

  insert into public.routine_logs (routine_id, log_date, status) values ('a1a1a1a1-0000-0000-0000-000000000001', today, 'done');
  insert into public.routine_logs (routine_id, log_date, status) values ('a1a1a1a1-0000-0000-0000-000000000001', today - 4, 'skipped');
  begin insert into public.routine_logs (routine_id, log_date) values ('a1a1a1a1-0000-0000-0000-000000000001', today); raise exception 'RT3a gagal: duplikat'; exception when unique_violation then null; end;
  begin insert into public.routine_logs (routine_id, log_date) values ('a1a1a1a1-0000-0000-0000-000000000001', today - 1); raise exception 'RT3b gagal: bukan jadwal'; exception when sqlstate 'P0001' then null; end;
  begin insert into public.routine_logs (routine_id, log_date) values ('a1a1a1a1-0000-0000-0000-000000000001', today + 4); raise exception 'RT3c gagal: masa depan'; exception when sqlstate 'P0001' then null; end;
  raise notice 'PASS RT3: catatan & validasi tanggal';

  -- pasangan (satu household) TIDAK boleh melihat / mengubah
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  select count(*) into n from public.routines; assert n = 0, 'RT4a gagal: pasangan melihat rutinitas';
  select count(*) into n from public.routine_logs; assert n = 0, 'RT4b gagal: pasangan melihat catatan';
  update public.routines set title = 'Hack'; get diagnostics n = row_count; assert n = 0, 'RT4c gagal';
  begin insert into public.routine_logs (user_id, routine_id, log_date) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a1a1a1a1-0000-0000-0000-000000000001', today - 8); raise exception 'RT4d gagal: catat atas nama orang lain'; exception when insufficient_privilege or foreign_key_violation or sqlstate 'P0001' then null; end;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  select count(*) into n from public.routines; assert n = 0, 'RT4e gagal: household lain';
  reset role;
  set local role anon;
  begin perform 1 from public.routines; raise exception 'RT4f gagal: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS RT4: privasi';

  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  delete from public.routines where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  select count(*) into n from public.routine_logs; assert n = 0, 'RT5 gagal: cascade catatan';
  reset role;
  raise notice 'PASS RT5: cascade';
end $$;
rollback;
