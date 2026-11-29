-- 008_family_meeting.test.sql — Uji Family Meeting & privasi check-in. Di-ROLLBACK.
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
insert into public.family_meetings (id, household_id, title, meeting_date, created_by) values
  ('99999999-0000-0000-0000-000000000009', '22222222-0000-0000-0000-000000000002', 'Rapat H2', now(), 'cccccccc-0000-0000-0000-000000000003');

-- M1: default, isolasi, shared
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.family_meetings (id, title, meeting_type, meeting_date) values ('a1a1a1a1-0000-0000-0000-0000000000a1', 'Rapat Mingguan', 'weekly', now());
  insert into public.meeting_agendas (id, meeting_id, title, sort_order) values ('a2a2a2a2-0000-0000-0000-0000000000a2', 'a1a1a1a1-0000-0000-0000-0000000000a1', 'Anggaran bulan depan', 1);
  insert into public.family_reviews (review_type, period_start, period_end, achievements) values ('monthly', date '2026-11-01', date '2026-11-30', 'Dana darurat naik');
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.family_meetings; assert n = 1, 'M1a gagal: pasangan melihat ' || n || ' rapat';
  select count(*) into n from public.family_reviews;  assert n = 1, 'M1b gagal';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.family_meetings where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'M1c gagal';
  select count(*) into n from public.v_meeting_summary where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'M1d gagal';
  reset role;
  raise notice 'PASS M1: default, isolasi, shared';
end $$;

-- M2: integritas relasi
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin
    insert into public.meeting_agendas (meeting_id, title) values ('99999999-0000-0000-0000-000000000009', 'X');
    raise exception 'M2a gagal: agenda ke rapat household lain diterima';
  exception when foreign_key_violation then null; end;

  insert into public.family_meetings (id, title, meeting_date) values ('a3a3a3a3-0000-0000-0000-0000000000a3', 'Rapat Lain', now());
  begin  -- agenda milik rapat lain
    insert into public.meeting_decisions (meeting_id, agenda_id, title) values ('a3a3a3a3-0000-0000-0000-0000000000a3', 'a2a2a2a2-0000-0000-0000-0000000000a2', 'Salah rapat');
    raise exception 'M2b gagal: keputusan menautkan agenda rapat lain';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.family_reviews (period_start, period_end) values (date '2026-12-31', date '2026-12-01');
    raise exception 'M2c gagal: periode terbalik diterima';
  exception when check_violation then null; end;
  begin
    insert into public.family_meetings (title, meeting_date, end_at) values ('Z', now(), now() - interval '1 hour');
    raise exception 'M2d gagal: end_at < start diterima';
  exception when check_violation then null; end;
  reset role;
  raise notice 'PASS M2: FK komposit & constraint';
end $$;

-- M3: keputusan -> tindak lanjut, completed_at, penghapusan aman
do $$
declare n int; c timestamptz;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.meeting_decisions (id, meeting_id, agenda_id, title, reason, responsible_user_id)
  values ('d1d1d1d1-0000-0000-0000-0000000000d1', 'a1a1a1a1-0000-0000-0000-0000000000a1', 'a2a2a2a2-0000-0000-0000-0000000000a2', 'Kurangi hiburan 20%', 'Fokus dana darurat', 'bbbbbbbb-0000-0000-0000-000000000002');
  insert into public.action_items (id, meeting_id, decision_id, title, assigned_to, due_date)
  values ('c1c1c1c1-0000-0000-0000-0000000000c1', 'a1a1a1a1-0000-0000-0000-0000000000a1', 'd1d1d1d1-0000-0000-0000-0000000000d1', 'Atur ulang anggaran', 'aaaaaaaa-0000-0000-0000-000000000001', current_date + 7);

  update public.action_items set status = 'done' where id = 'c1c1c1c1-0000-0000-0000-0000000000c1';
  select completed_at into c from public.action_items where id = 'c1c1c1c1-0000-0000-0000-0000000000c1'; assert c is not null, 'M3a gagal: completed_at kosong';
  update public.action_items set status = 'todo' where id = 'c1c1c1c1-0000-0000-0000-0000000000c1';
  select completed_at into c from public.action_items where id = 'c1c1c1c1-0000-0000-0000-0000000000c1'; assert c is null, 'M3b gagal: completed_at tidak dikosongkan';

  delete from public.meeting_agendas where id = 'a2a2a2a2-0000-0000-0000-0000000000a2';
  select count(*) into n from public.meeting_decisions where id = 'd1d1d1d1-0000-0000-0000-0000000000d1' and agenda_id is null; assert n = 1, 'M3c gagal: keputusan hilang/agenda tidak di-NULL-kan';

  delete from public.meeting_decisions where id = 'd1d1d1d1-0000-0000-0000-0000000000d1';
  select count(*) into n from public.action_items where id = 'c1c1c1c1-0000-0000-0000-0000000000c1' and decision_id is null; assert n = 1, 'M3d gagal: tindak lanjut hilang/tautan tidak di-NULL-kan';

  delete from public.family_meetings where id = 'a1a1a1a1-0000-0000-0000-0000000000a1';
  select count(*) into n from public.action_items where id = 'c1c1c1c1-0000-0000-0000-0000000000c1' and meeting_id is null; assert n = 1, 'M3e gagal: tindak lanjut hilang saat rapat dihapus';
  reset role;
  raise notice 'PASS M3: keputusan -> tindak lanjut & penghapusan aman';
end $$;

-- M4: privasi check-in pasangan
do $$
declare n int; rc int;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.relationship_checkins (id, mood, satisfaction_score, concerns) values ('11111111-aaaa-0000-0000-000000000001', 'good', 4, 'Rahasia A');
  insert into public.relationship_checkins (id, mood, satisfaction_score, appreciation, is_shared) values ('22222222-aaaa-0000-0000-000000000002', 'very_good', 5, 'Terima kasih', true);
  begin
    insert into public.relationship_checkins (satisfaction_score) values (6);
    raise exception 'M4a gagal: skor 6 diterima';
  exception when check_violation then null; end;
  begin  -- atas nama pasangan
    insert into public.relationship_checkins (user_id, concerns) values ('bbbbbbbb-0000-0000-0000-000000000002', 'palsu');
    raise exception 'M4b gagal: check-in atas nama pasangan diterima';
  exception when insufficient_privilege then null; end;
  reset role;

  -- B hanya melihat yang dibagikan
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.relationship_checkins; assert n = 1, 'M4c gagal: B melihat ' || n || ' check-in (harus 1: yang dibagikan)';
  select count(*) into n from public.relationship_checkins where concerns = 'Rahasia A'; assert n = 0, 'M4d gagal: B membaca catatan privat A';
  update public.relationship_checkins set appreciation = 'diubah B' where id = '22222222-aaaa-0000-0000-000000000002';
  get diagnostics rc = row_count; assert rc = 0, 'M4e gagal: B mengubah check-in A';
  delete from public.relationship_checkins where id = '22222222-aaaa-0000-0000-000000000002';
  get diagnostics rc = row_count; assert rc = 0, 'M4f gagal: B menghapus check-in A';
  reset role;

  -- orang luar tidak melihat apa pun, termasuk yang dibagikan
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.relationship_checkins; assert n = 0, 'M4g gagal: orang luar melihat check-in';
  reset role;

  -- A membatalkan berbagi -> B tidak melihat lagi
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  update public.relationship_checkins set is_shared = false where id = '22222222-aaaa-0000-0000-000000000002';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into n from public.relationship_checkins; assert n = 0, 'M4h gagal: B masih melihat setelah berbagi dibatalkan';
  reset role;
  raise notice 'PASS M4: check-in privat per pemilik, berbagi eksplisit';
end $$;

-- M5: view ringkasan + anon
do $$
declare s record;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  insert into public.family_meetings (id, title, meeting_date) values ('a5a5a5a5-0000-0000-0000-0000000000a5', 'Rapat Bulanan', now());
  insert into public.meeting_agendas (meeting_id, title) values ('a5a5a5a5-0000-0000-0000-0000000000a5', 'A1'), ('a5a5a5a5-0000-0000-0000-0000000000a5', 'A2');
  insert into public.action_items (meeting_id, title, status) values ('a5a5a5a5-0000-0000-0000-0000000000a5', 'T1', 'done'), ('a5a5a5a5-0000-0000-0000-0000000000a5', 'T2', 'todo');
  select * into s from public.v_meeting_summary where meeting_id = 'a5a5a5a5-0000-0000-0000-0000000000a5';
  assert s.agenda_count = 2 and s.action_count = 2 and s.open_action_count = 1 and s.decision_count = 0, 'M5a gagal: ringkasan salah';
  reset role;
  set local role anon;
  begin perform 1 from public.family_meetings; raise exception 'M5b gagal'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.relationship_checkins; raise exception 'M5c gagal'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS M5: view ringkasan & anon';
end $$;

rollback;
