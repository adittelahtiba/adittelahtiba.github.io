-- 020_recipes_snacks.test.sql — Uji modul Resep. Di-ROLLBACK.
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
insert into public.recipes (household_id, title) values ('22222222-0000-0000-0000-000000000002', 'Resep H2');

do $$
declare n int; r record;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true); set local role authenticated;
  insert into public.recipes (title, meal_type, rating, source_url) values ('Nasi Goreng', 'breakfast', 5, 'https://example.com/x');
  select * into r from public.recipes where title = 'Nasi Goreng';
  assert r.household_id = '11111111-0000-0000-0000-000000000001', 'RC1a gagal: default household';
  assert r.created_by = 'aaaaaaaa-0000-0000-0000-000000000001', 'RC1b gagal: created_by';
  assert r.servings = 2 and r.is_favorite = false and r.tags = '{}', 'RC1c gagal: default';
  select count(*) into n from public.recipes; assert n = 1, 'RC1d gagal: isolasi, terlihat ' || n;
  raise notice 'PASS RC1: default & isolasi';

  begin insert into public.recipes (title, meal_type) values ('X1', 'brunch'); raise exception 'RC2a gagal'; exception when check_violation then null; end;
  begin insert into public.recipes (title, rating) values ('X2', 6); raise exception 'RC2b gagal'; exception when check_violation then null; end;
  begin insert into public.recipes (title, source_url) values ('X3', 'javascript:alert(1)'); raise exception 'RC2c gagal'; exception when check_violation then null; end;
  begin insert into public.recipes (title) values ('  nasi goreng '); raise exception 'RC2d gagal'; exception when unique_violation then null; end;
  begin insert into public.recipes (title) values ('   '); raise exception 'RC2e gagal'; exception when check_violation then null; end;
  insert into public.recipes (title, meal_type) values ('Americano', 'drink');
  insert into public.recipes (title, meal_type) values ('Cimol', 'snack');
  raise notice 'PASS RC2: constraint';

  -- anggota lain di household sama dapat mengubah; household lain tidak
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
  update public.recipes set is_favorite = true where title = 'Nasi Goreng';
  select count(*) into n from public.recipes where is_favorite; assert n = 1, 'RC3a gagal: pasangan tak bisa ubah';
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
  update public.recipes set is_favorite = true where title = 'Nasi Goreng';
  get diagnostics n = row_count; assert n = 0, 'RC3b gagal: lintas household';
  delete from public.recipes where title = 'Nasi Goreng';
  get diagnostics n = row_count; assert n = 0, 'RC3c gagal: hapus lintas household';
  reset role;
  set local role anon;
  begin perform 1 from public.recipes; raise exception 'RC3d gagal: anon'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'PASS RC3: RLS';
end $$;
rollback;
