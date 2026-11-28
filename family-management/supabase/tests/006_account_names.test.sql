-- 006_account_names.test.sql — Uji aturan nama akun per pemilik. Di-ROLLBACK.
begin;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'test-a@example.invalid'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'test-b@example.invalid');
insert into public.households (id, name) values ('11111111-0000-0000-0000-000000000001', 'TEST H1');

do $$
begin
  insert into public.accounts (household_id, name, account_type, owner_id) values
    ('11111111-0000-0000-0000-000000000001', 'BCA', 'bank', 'aaaaaaaa-0000-0000-0000-000000000001'),
    ('11111111-0000-0000-0000-000000000001', 'BCA', 'bank', 'bbbbbbbb-0000-0000-0000-000000000002');
  begin  -- pemilik sama, nama sama (beda kapital/spasi)
    insert into public.accounts (household_id, name, account_type, owner_id)
    values ('11111111-0000-0000-0000-000000000001', ' bca ', 'bank', 'aaaaaaaa-0000-0000-0000-000000000001');
    raise exception 'A1 gagal: duplikat pemilik sama diterima';
  exception when unique_violation then null; end;

  insert into public.accounts (household_id, name, account_type) values ('11111111-0000-0000-0000-000000000001', 'Tabungan Bersama', 'bank');
  begin  -- dua akun bersama bernama sama
    insert into public.accounts (household_id, name, account_type) values ('11111111-0000-0000-0000-000000000001', 'tabungan bersama', 'bank');
    raise exception 'A2 gagal: duplikat akun bersama diterima';
  exception when unique_violation then null; end;
  raise notice 'PASS A1-A2: nama akun unik per pemilik';
end $$;
rollback;
