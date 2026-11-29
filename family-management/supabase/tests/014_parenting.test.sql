-- 014_parenting.test.sql — Uji Parenting. Di-ROLLBACK.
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
insert into public.children (id, household_id, name, created_by) values ('c9c9c9c9-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Anak H2', 'cccccccc-0000-0000-0000-000000000003');
do $$
declare n int; pid uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.parenting_plans (id, title, estimated_budget) values ('a1a1a1a1-0000-0000-0000-000000000001', 'Dana persalinan', 30000000);
  insert into public.parenting_activities (title, parenting_plan_id) values ('Kelas parenting', 'a1a1a1a1-0000-0000-0000-000000000001');
  insert into public.children (id, name, birth_date) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Anak', date '2027-01-01');
  insert into public.child_development_records (child_id, title) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Imunisasi pertama');
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.children; assert n = 1, 'PA1a gagal';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.children where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'PA1b gagal: data anak bocor';
  select count(*) into n from public.child_development_records; assert n = 0, 'PA1c gagal: perkembangan anak bocor';
  reset role;
  raise notice 'PASS PA1: default, shared, isolasi';
end $$;
do $$
declare n int; pid uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  begin insert into public.child_development_records (child_id, title) values ('c9c9c9c9-0000-0000-0000-000000000009', 'X'); raise exception 'PA2a gagal: catatan ke anak household lain'; exception when foreign_key_violation then null; end;
  begin insert into public.parenting_plans (title, status) values ('X', 'bogus'); raise exception 'PA2b gagal'; exception when check_violation then null; end;
  delete from public.parenting_plans where id = 'a1a1a1a1-0000-0000-0000-000000000001';
  select parenting_plan_id into pid from public.parenting_activities where title = 'Kelas parenting'; assert pid is null, 'PA2c gagal: set null';
  select count(*) into n from public.parenting_activities; assert n = 1, 'PA2d gagal: aktivitas ikut terhapus';
  delete from public.children where id = 'c1c1c1c1-0000-0000-0000-000000000001';
  select count(*) into n from public.child_development_records; assert n = 0, 'PA2e gagal: cascade';
  reset role;
  set local role anon;
  begin perform 1 from public.children; raise exception 'PA2f gagal: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS PA2: integritas, set null, cascade, anon';
end $$;
rollback;
