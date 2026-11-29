-- 009_risk.test.sql — Uji modul Risk. Di-ROLLBACK.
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
insert into public.risk_register (id, household_id, title, likelihood, impact, created_by) values
  ('99999999-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Risiko H2', 3, 3, 'cccccccc-0000-0000-0000-000000000003');

-- R1: skor/level dihitung database, tidak bisa diisi manual; isolasi
do $$
declare s int; l text; n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.risk_register (id, title, likelihood, impact) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'Kehilangan penghasilan', 4, 5);
  select risk_score, risk_level into s, l from public.risk_register where id = 'a1a1a1a1-0000-0000-0000-0000000000a1';
  assert s = 20 and l = 'critical', 'R1a gagal: skor/level = ' || s || '/' || l;
  update public.risk_register set likelihood = 1, impact = 4 where id = 'a1a1a1a1-0000-0000-0000-0000000000a1';
  select risk_score, risk_level into s, l from public.risk_register where id = 'a1a1a1a1-0000-0000-0000-0000000000a1';
  assert s = 4 and l = 'low', 'R1b gagal: skor tidak ikut berubah (' || s || '/' || l || ')';
  begin
    insert into public.risk_register (title, likelihood, impact, risk_score) values ('Curang', 1, 1, 25);
    raise exception 'R1c gagal: risk_score manual diterima';
  exception when generated_always then null; end;
  begin
    insert into public.risk_register (title, likelihood, impact) values ('X', 6, 1);
    raise exception 'R1d gagal: likelihood 6 diterima';
  exception when check_violation then null; end;
  select count(*) into n from public.risk_register; assert n = 1, 'R1e gagal: A melihat ' || n;
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.risk_register where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'R1f gagal';
  select count(*) into n from public.v_risk_overview where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'R1g gagal';
  reset role;
  raise notice 'PASS R1: skor dihitung database & isolasi';
end $$;

-- R2: mitigasi
do $$
declare n int; c timestamptz; o record;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin
    insert into public.risk_mitigations (risk_id, action_title) values ('99999999-0000-0000-0000-000000000009', 'X');
    raise exception 'R2a gagal: mitigasi ke risiko household lain diterima';
  exception when foreign_key_violation then null; end;
  insert into public.risk_mitigations (id, risk_id, action_title) values ('b1b1b1b1-0000-0000-0000-0000000000b1', 'a1a1a1a1-0000-0000-0000-0000000000a1', 'Dana darurat 6 bulan');
  insert into public.risk_mitigations (risk_id, action_title, status) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'Asuransi', 'done');
  select completed_at into c from public.risk_mitigations where action_title = 'Asuransi'; assert c is not null, 'R2b gagal: completed_at kosong';
  select * into o from public.v_risk_overview where risk_id = 'a1a1a1a1-0000-0000-0000-0000000000a1';
  assert o.mitigation_count = 2 and o.mitigation_done_count = 1 and o.mitigation_open_count = 1, 'R2c gagal: view salah';
  reset role;
  raise notice 'PASS R2: mitigasi';
end $$;

-- R3: review_risk atomik + riwayat immutable
do $$
declare r public.risk_reviews; s int; rc int;
begin
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  r := public.review_risk('a1a1a1a1-0000-0000-0000-0000000000a1', 2, 5, 'Sudah ada tabungan', date '2027-03-01');
  assert r.previous_score = 4 and r.new_score = 10 and r.reviewed_by = 'bbbbbbbb-0000-0000-0000-000000000002', 'R3a gagal: riwayat salah';
  select risk_score into s from public.risk_register where id = 'a1a1a1a1-0000-0000-0000-0000000000a1'; assert s = 10, 'R3b gagal: skor risiko tidak diperbarui';
  assert (select review_date from public.risk_register where id = 'a1a1a1a1-0000-0000-0000-0000000000a1') = date '2027-03-01', 'R3c gagal';
  begin perform public.review_risk('a1a1a1a1-0000-0000-0000-0000000000a1', 9, 1); raise exception 'R3d gagal: nilai 9 diterima';
  exception when check_violation then null; end;
  begin insert into public.risk_reviews (risk_id, previous_score, new_score) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 1, 1); raise exception 'R3e gagal: INSERT langsung diterima';
  exception when insufficient_privilege then null; end;
  begin update public.risk_reviews set new_score = 1; raise exception 'R3f gagal: UPDATE langsung diterima';
  exception when insufficient_privilege then null; end;
  begin delete from public.risk_reviews; raise exception 'R3g gagal: DELETE langsung diterima';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.risk_reviews) = 1, 'R3h gagal: pasangan tidak melihat riwayat';
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  begin perform public.review_risk('a1a1a1a1-0000-0000-0000-0000000000a1', 1, 1); raise exception 'R3i gagal: orang luar meninjau risiko H1';
  exception when sqlstate 'P0002' then null; end;
  assert (select count(*) from public.risk_reviews) = 0, 'R3j gagal: orang luar melihat riwayat';
  reset role;
  raise notice 'PASS R3: review_risk atomik, riwayat immutable, anti lintas household';
end $$;

-- R4: kontak & rencana darurat, cascade, anon
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.emergency_contacts (name, phone, contact_type) values ('RS Terdekat', '119', 'medical');
  insert into public.emergency_plans (title, instructions, status) values ('Kebakaran', '1. Matikan listrik', 'active');
  begin insert into public.emergency_plans (title, instructions) values ('Kosong', '  '); raise exception 'R4a gagal: instruksi kosong diterima';
  exception when check_violation then null; end;
  delete from public.risk_register where id = 'a1a1a1a1-0000-0000-0000-0000000000a1';
  select count(*) into n from public.risk_mitigations; assert n = 0, 'R4b gagal: mitigasi tidak ikut terhapus';
  select count(*) into n from public.risk_reviews; assert n = 0, 'R4c gagal: riwayat tidak ikut terhapus';
  reset role;
  set local role anon;
  begin perform 1 from public.risk_register; raise exception 'R4d gagal'; exception when insufficient_privilege then null; end;
  begin perform public.review_risk(gen_random_uuid(), 1, 1); raise exception 'R4e gagal'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS R4: kontak, rencana, cascade, anon';
end $$;
rollback;
