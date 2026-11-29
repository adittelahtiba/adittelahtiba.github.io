-- 017_notifications.test.sql — Uji notifikasi. Di-ROLLBACK. (Lokal: jalankan tests/stubs/roles_stub.sql dulu.)
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'test-a@example.invalid'), ('bbbbbbbb-0000-0000-0000-000000000002', 'test-b@example.invalid'), ('cccccccc-0000-0000-0000-000000000003', 'test-c@example.invalid');
insert into public.households (id, name) values ('11111111-0000-0000-0000-000000000001', 'TEST H1'), ('22222222-0000-0000-0000-000000000002', 'TEST H2');
insert into public.household_members (household_id, user_id, role) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'husband'), ('11111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'wife'), ('22222222-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'husband');

-- Fixture sebagai superuser. "Hari ini" = tanggal Jakarta.
create temp table _t as select (now() at time zone 'Asia/Jakarta')::date as today;
insert into public.household_tasks (household_id, title, due_date, status, created_by) select '11111111-0000-0000-0000-000000000001', 'Tugas hari ini', today, 'todo', 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.household_tasks (household_id, title, due_date, status, created_by) select '11111111-0000-0000-0000-000000000001', 'Tugas besok', today + 1, 'todo', 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.household_tasks (household_id, title, due_date, status, created_by) select '11111111-0000-0000-0000-000000000001', 'Tugas terlambat', today - 5, 'in_progress', 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.household_tasks (household_id, title, due_date, status, created_by) select '11111111-0000-0000-0000-000000000001', 'Terlalu lama', today - 40, 'todo', 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.household_tasks (household_id, title, due_date, status, created_by) select '11111111-0000-0000-0000-000000000001', 'Sudah selesai', today, 'done', 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.household_tasks (household_id, title, due_date, status, created_by) select '11111111-0000-0000-0000-000000000001', 'Lusa', today + 2, 'todo', 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.household_tasks (household_id, title, due_date, status, created_by) select '22222222-0000-0000-0000-000000000002', 'Tugas H2', today, 'todo', 'cccccccc-0000-0000-0000-000000000003' from _t;
insert into public.family_events (household_id, title, start_at, created_by) select '11111111-0000-0000-0000-000000000001', 'Kondangan', (today::text || ' 10:00+07')::timestamptz, 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.family_events (household_id, title, start_at, created_by) select '11111111-0000-0000-0000-000000000001', 'Kemarin', ((today - 1)::text || ' 10:00+07')::timestamptz, 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.health_schedules (household_id, user_id, title, scheduled_at, is_shared) select '11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Cek gula darah', (today::text || ' 08:00+07')::timestamptz, true from _t;
insert into public.important_dates (household_id, title, date, recurring_yearly, created_by) select '11111111-0000-0000-0000-000000000001', 'Ulang tahun Ibu', make_date(1960, extract(month from today)::int, extract(day from today)::int), true, 'aaaaaaaa-0000-0000-0000-000000000001' from _t;
insert into public.important_dates (household_id, title, date, recurring_yearly, created_by) select '11111111-0000-0000-0000-000000000001', 'Anniversary', today + 1, false, 'aaaaaaaa-0000-0000-0000-000000000001' from _t;

do $$
declare n int; t date;
begin
  select today into t from _t;
  -- NT1: pemindai membuat notifikasi yang benar
  n := private.build_notifications();
  assert n > 0, 'NT1a gagal: tidak ada notifikasi';
  assert (select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and title like 'Tugas rumah:%' and kind = 'today') = 1, 'NT1b gagal: tugas hari ini';
  assert (select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and title = 'Tugas rumah: Tugas besok' and kind = 'soon') = 1, 'NT1c gagal: tugas besok';
  assert (select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and title = 'Tugas rumah: Tugas terlambat' and kind = 'overdue' and body = 'Terlambat 5 hari') = 1, 'NT1d gagal: terlambat';
  assert (select count(*) from public.notifications where title like '%Terlalu lama%') = 0, 'NT1e gagal: >30 hari ikut';
  assert (select count(*) from public.notifications where title like '%Sudah selesai%') = 0, 'NT1f gagal: selesai ikut';
  assert (select count(*) from public.notifications where title like '%Lusa%') = 0, 'NT1g gagal: lusa ikut';
  assert (select count(*) from public.notifications where title like '%Tugas H2%' and household_id = '11111111-0000-0000-0000-000000000001') = 0, 'NT1h gagal';
  assert (select count(*) from public.notifications where title like '%Tugas H2%' and user_id = 'cccccccc-0000-0000-0000-000000000003') = 1, 'NT1i gagal: H2 tidak dapat';
  assert (select count(*) from public.notifications where title = 'Agenda: Kondangan' and user_id in ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002')) = 2, 'NT1j gagal: agenda untuk keduanya';
  assert (select count(*) from public.notifications where title = 'Agenda: Kemarin') = 0, 'NT1k gagal: agenda lewat dianggap terlambat';
  assert (select count(*) from public.notifications where title = 'Tanggal penting: Ulang tahun Ibu' and kind = 'today') = 2, 'NT1l gagal: ulang tahun berulang';
  assert (select count(*) from public.notifications where title = 'Tanggal penting: Anniversary' and kind = 'soon') = 2, 'NT1m gagal: tanggal sekali';
  raise notice 'PASS NT1: pemindai (hari ini/besok/terlambat/batas/privasi household)';
end $$;

do $$
declare n int;
begin
  -- NT2: kesehatan hanya untuk pemilik; idempoten
  assert (select count(*) from public.notifications where title = 'Jadwal kesehatan: Cek gula darah' and user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 1, 'NT2a gagal: pemilik tidak dapat';
  assert (select count(*) from public.notifications where title = 'Jadwal kesehatan: Cek gula darah' and user_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 0, 'NT2b gagal: pasangan dapat notifikasi kesehatan (walau dibagikan)';
  n := private.build_notifications();
  assert n = 0, 'NT2c gagal: pemindaian ulang menambah ' || n;
  raise notice 'PASS NT2: kesehatan khusus pemilik, idempoten';
end $$;

do $$
declare n int; rid uuid; ok boolean;
begin
  -- NT3: RLS klien
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.notifications; assert n > 0, 'NT3a gagal';
  assert (select count(*) from public.notifications where user_id <> 'bbbbbbbb-0000-0000-0000-000000000002') = 0, 'NT3b gagal: melihat notifikasi orang lain';
  select id into rid from public.notifications limit 1;
  update public.notifications set read_at = now() where id = rid;
  get diagnostics n = row_count; assert n = 1, 'NT3c gagal: tandai dibaca';
  begin update public.notifications set title = 'hack' where id = rid; raise exception 'NT3d gagal: judul bisa diubah'; exception when insufficient_privilege then null; end;
  begin insert into public.notifications (household_id, user_id, kind, module, title, dedupe_key) values ('11111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'info', 'risk', 'palsu', 'x'); raise exception 'NT3e gagal: klien bisa insert'; exception when insufficient_privilege then null; end;
  begin perform private.build_notifications(); raise exception 'NT3f gagal: klien memanggil private'; exception when insufficient_privilege then null; end;
  begin perform public.generate_notifications_all(); raise exception 'NT3g gagal: klien memanggil generate_all'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.notifications where household_id = '11111111-0000-0000-0000-000000000001'; assert n = 0, 'NT3h gagal: household lain';
  reset role;
  set local role anon;
  begin perform 1 from public.notifications; raise exception 'NT3i gagal: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS NT3: RLS & hak eksekusi';
end $$;

do $$
declare n int; t date;
begin
  -- NT4: refresh_my_notifications hanya household sendiri; fungsi tanggal
  select today into t from _t;
  insert into public.household_tasks (household_id, title, due_date, created_by) values ('11111111-0000-0000-0000-000000000001', 'Baru dibuat', t, 'aaaaaaaa-0000-0000-0000-000000000001');
  insert into public.household_tasks (household_id, title, due_date, created_by) values ('22222222-0000-0000-0000-000000000002', 'Baru H2', t, 'cccccccc-0000-0000-0000-000000000003');
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  n := public.refresh_my_notifications(); assert n = 2, 'NT4a gagal: harus 2 (A dan B), dapat ' || n;
  n := public.refresh_my_notifications(); assert n = 0, 'NT4b gagal: tidak idempoten';
  reset role;
  assert (select count(*) from public.notifications where title like '%Baru H2%') = 0, 'NT4c gagal: refresh menyentuh household lain';
  assert private.next_annual(date '2000-02-29', date '2027-01-10') = date '2027-02-28', 'NT4d gagal: 29 Feb non-kabisat';
  assert private.next_annual(date '2000-02-29', date '2028-01-10') = date '2028-02-29', 'NT4e gagal: 29 Feb kabisat';
  assert private.next_annual(date '1990-03-05', date '2026-03-06') = date '2027-03-05', 'NT4f gagal: tahun depan';
  assert private.next_annual(date '1990-03-05', date '2026-03-05') = date '2026-03-05', 'NT4g gagal: hari ini';
  raise notice 'PASS NT4: refresh per household & tanggal tahunan';
end $$;

do $$
declare n int;
begin
  -- NT5: langganan push & preferensi
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  perform public.register_push_subscription('https://push.example/abc', 'p256', 'authkey', 'UA');
  begin perform public.register_push_subscription('http://insecure/x', 'p', 'a'); raise exception 'NT5a gagal: http diterima'; exception when check_violation then null; end;
  insert into public.notification_preferences (user_id, email_enabled) values ('aaaaaaaa-0000-0000-0000-000000000001', true);
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true); set local role authenticated;
  select count(*) into n from public.push_subscriptions; assert n = 0, 'NT5b gagal: melihat langganan orang lain';
  perform public.register_push_subscription('https://push.example/abc', 'p256b', 'authb', 'UA2');  -- perangkat berpindah akun
  select count(*) into n from public.push_subscriptions where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'; assert n = 1, 'NT5c gagal: perangkat tidak pindah';
  select count(*) into n from public.notification_preferences; assert n = 0, 'NT5d gagal: melihat preferensi orang lain';
  begin insert into public.notification_preferences (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'); raise exception 'NT5e gagal: tulis preferensi orang lain'; exception when insufficient_privilege then null; end;
  begin insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('bbbbbbbb-0000-0000-0000-000000000002', 'https://x', 'p', 'a'); raise exception 'NT5f gagal: insert langsung'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS NT5: langganan push & preferensi';
end $$;
rollback;
