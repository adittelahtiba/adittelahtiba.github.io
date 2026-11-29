-- 012_family_social.test.sql — Uji Family & Social. Di-ROLLBACK.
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
insert into public.family_contacts (id, household_id, name, created_by) values
  ('c9c9c9c9-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Kontak H2', 'cccccccc-0000-0000-0000-000000000003');
insert into public.social_activities (id, household_id, title, created_by) values
  ('d9d9d9d9-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Acara H2', 'cccccccc-0000-0000-0000-000000000003');

do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.family_contacts (id, name, relationship, birthday) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Ibu', 'Orang tua', date '1965-03-04');
  insert into public.social_activities (id, title, estimated_budget) values ('d1d1d1d1-0000-0000-0000-000000000001', 'Arisan', 500000);
  insert into public.social_activity_contacts (social_activity_id, contact_id) values ('d1d1d1d1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001');
  insert into public.important_dates (id, contact_id, title, date, date_type, recurring_yearly)
    values ('e1e1e1e1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 'Ulang tahun Ibu', date '1965-03-04', 'birthday', true);
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.family_contacts; assert n = 1, 'FS1a gagal: pasangan tidak melihat';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.important_dates where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'FS1b gagal';
  reset role;
  raise notice 'PASS FS1: default, shared, isolasi';
end $$;

do $$
declare n int; cid uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  begin
    insert into public.social_activity_contacts (social_activity_id, contact_id) values ('d1d1d1d1-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001');
    raise exception 'FS2a gagal: peserta ganda diterima';
  exception when unique_violation then null; end;
  begin
    insert into public.social_activity_contacts (social_activity_id, contact_id) values ('d9d9d9d9-0000-0000-0000-000000000009', 'c1c1c1c1-0000-0000-0000-000000000001');
    raise exception 'FS2b gagal: aktivitas household lain diterima';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.important_dates (title, date, contact_id) values ('X', date '2026-01-01', 'c9c9c9c9-0000-0000-0000-000000000009');
    raise exception 'FS2c gagal: kontak household lain diterima';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.social_activities (title, estimated_budget) values ('X', -1);
    raise exception 'FS2d gagal: anggaran negatif';
  exception when check_violation then null; end;
  reset role;
  raise notice 'PASS FS2: integritas lintas household';
end $$;

do $$
declare n int; cid uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  delete from public.family_contacts where id = 'c1c1c1c1-0000-0000-0000-000000000001';
  select count(*) into n from public.social_activity_contacts; assert n = 0, 'FS3a gagal: peserta tidak ikut terhapus';
  select contact_id into cid from public.important_dates where id = 'e1e1e1e1-0000-0000-0000-000000000001';
  assert cid is null, 'FS3b gagal: contact_id harus NULL';
  select count(*) into n from public.important_dates; assert n = 1, 'FS3c gagal: tanggal penting ikut terhapus';
  reset role;
  set local role anon;
  begin perform 1 from public.family_contacts; raise exception 'FS3d gagal: anon';
  exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS FS3: cascade/set null & anon';
end $$;
rollback;
