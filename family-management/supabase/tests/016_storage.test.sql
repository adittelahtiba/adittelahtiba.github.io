-- 016_storage.test.sql — Uji kebijakan Storage & kolom berkas. Di-ROLLBACK.
-- Di Supabase: tabel storage.objects sudah ada. Lokal: jalankan tests/stubs/storage_stub.sql dulu.
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'test-a@example.invalid'), ('bbbbbbbb-0000-0000-0000-000000000002', 'test-b@example.invalid'), ('cccccccc-0000-0000-0000-000000000003', 'test-c@example.invalid');
insert into public.households (id, name) values ('11111111-0000-0000-0000-000000000001', 'TEST H1'), ('22222222-0000-0000-0000-000000000002', 'TEST H2');
insert into public.household_members (household_id, user_id, role) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'husband'), ('11111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'wife'), ('22222222-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'husband');

do $$
declare n int;
begin
  -- ST1: area assets dibagi household, tidak bocor ke household lain / path palsu
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into storage.objects (bucket_id, name) values ('household-files', '11111111-0000-0000-0000-000000000001/assets/stnk.pdf');
  begin insert into storage.objects (bucket_id, name) values ('household-files', '22222222-0000-0000-0000-000000000002/assets/x.pdf'); raise exception 'ST1a gagal: tulis ke household lain'; exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id, name) values ('household-files', 'bukan-uuid/assets/x.pdf'); raise exception 'ST1b gagal: path non-uuid'; exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id, name) values ('household-files', '11111111-0000-0000-0000-000000000001/lainnya/x.pdf'); raise exception 'ST1c gagal: area tak dikenal'; exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id, name) values ('lain-bucket', '11111111-0000-0000-0000-000000000001/assets/x.pdf'); raise exception 'ST1d gagal'; exception when insufficient_privilege or foreign_key_violation then null; end;
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from storage.objects where name = '11111111-0000-0000-0000-000000000001/assets/stnk.pdf'; assert n = 1, 'ST1e gagal: pasangan tidak melihat';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from storage.objects; assert n = 0, 'ST1f gagal: household lain melihat';
  reset role;
  raise notice 'PASS ST1: area assets/children terisolasi per household';
end $$;

do $$
declare n int;
begin
  -- ST2: health = per pemilik; pasangan hanya bila catatan dibagikan
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into storage.objects (bucket_id, name) values ('household-files', '11111111-0000-0000-0000-000000000001/health/aaaaaaaa-0000-0000-0000-000000000001/lab.pdf');
  begin insert into storage.objects (bucket_id, name) values ('household-files', '11111111-0000-0000-0000-000000000001/health/bbbbbbbb-0000-0000-0000-000000000002/palsu.pdf'); raise exception 'ST2a gagal: unggah atas nama pasangan'; exception when insufficient_privilege then null; end;
  insert into public.health_records (id, title, document_path) values ('d1d1d1d1-0000-0000-0000-000000000001', 'Lab', '11111111-0000-0000-0000-000000000001/health/aaaaaaaa-0000-0000-0000-000000000001/lab.pdf');
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from storage.objects where name like '%/health/%'; assert n = 0, 'ST2b gagal: berkas privat terlihat pasangan';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  update public.health_records set is_shared = true where id = 'd1d1d1d1-0000-0000-0000-000000000001';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from storage.objects where name = '11111111-0000-0000-0000-000000000001/health/aaaaaaaa-0000-0000-0000-000000000001/lab.pdf'; assert n = 1, 'ST2c gagal: dibagikan tapi berkas tak terlihat';
  delete from storage.objects where name = '11111111-0000-0000-0000-000000000001/health/aaaaaaaa-0000-0000-0000-000000000001/lab.pdf';
  get diagnostics n = row_count; assert n = 0, 'ST2d gagal: pasangan menghapus berkas';
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from storage.objects; assert n = 0, 'ST2e gagal';
  reset role;
  raise notice 'PASS ST2: health privat per pemilik, berbagi via catatan';
end $$;

do $$
begin
  -- ST3: kolom penunjuk berkas dibatasi
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  begin insert into public.asset_documents (document_name, file_path) values ('X', '22222222-0000-0000-0000-000000000002/assets/x.pdf'); raise exception 'ST3a gagal: menunjuk household lain'; exception when check_violation then null; end;
  insert into public.asset_documents (document_name, file_path) values ('STNK', '11111111-0000-0000-0000-000000000001/assets/stnk.pdf');
  begin insert into public.health_records (title, document_path) values ('X', '11111111-0000-0000-0000-000000000001/health/bbbbbbbb-0000-0000-0000-000000000002/x.pdf'); raise exception 'ST3b gagal: menunjuk folder pasangan'; exception when check_violation then null; end;
  begin insert into public.child_development_records (child_id, title, document_path) values (gen_random_uuid(), 'X', 'x'); raise exception 'ST3c gagal'; exception when foreign_key_violation or check_violation then null; end;
  reset role;
  raise notice 'PASS ST3: file_path/document_path dibatasi';
end $$;
rollback;
