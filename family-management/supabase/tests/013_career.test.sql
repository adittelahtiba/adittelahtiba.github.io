-- 013_career.test.sql — Uji Career. Di-ROLLBACK.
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
declare n int; s text;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.career_goals (id, title, progress_percentage) values ('a1a1a1a1-0000-0000-0000-000000000001', 'Naik jabatan', 40);
  insert into public.skills (name) values ('SQL');
  insert into public.career_records (company_name, position, start_date) values ('PT X', 'Analis', date '2024-01-01');
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.career_goals; assert n = 1, 'CR1a gagal: pasangan tidak melihat';
  select count(*) into n from public.career_goals where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'; assert n = 1, 'CR1b gagal: pemilik harus Aditya';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.skills; assert n = 0, 'CR1c gagal';
  reset role;
  raise notice 'PASS CR1: default pemilik, shared, isolasi';
end $$;

do $$
declare s text;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  update public.career_goals set progress_percentage = 100 where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  select status into s from public.career_goals where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  assert s = 'completed', 'CR2a gagal: progres 100 harus selesai, dapat ' || s;
  insert into public.learning_activities (id, title, status, progress_percentage) values ('b1b1b1b1-0000-0000-0000-000000000001', 'Kursus', 'in_progress', 100);
  select status into s from public.learning_activities where id = 'b1b1b1b1-0000-0000-0000-000000000001';
  assert s = 'completed', 'CR2b gagal: ' || s;
  reset role;
  raise notice 'PASS CR2: progres 100 persen otomatis selesai';
end $$;

do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  begin insert into public.skills (name) values ('sql'); raise exception 'CR3a gagal: skill ganda'; exception when unique_violation then null; end;
  begin insert into public.career_goals (title, progress_percentage) values ('X', 101); raise exception 'CR3b gagal: progres >100'; exception when check_violation then null; end;
  begin insert into public.learning_activities (title, certificate_url) values ('X', 'javascript:alert(1)'); raise exception 'CR3c gagal: url non-http'; exception when check_violation then null; end;
  begin insert into public.career_records (company_name, position, start_date, end_date) values ('X', 'Y', date '2025-01-02', date '2025-01-01'); raise exception 'CR3d gagal'; exception when check_violation then null; end;
  reset role;
  set local role anon;
  begin perform 1 from public.career_goals; raise exception 'CR3e gagal: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS CR3: validasi';
end $$;
rollback;
