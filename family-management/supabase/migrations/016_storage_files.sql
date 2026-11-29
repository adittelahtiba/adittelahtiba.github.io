-- =============================================================================
-- 016_storage_files.sql — Unggah berkas (Supabase Storage). Idempotent. Prasyarat: 001–015.
--
-- Bucket privat `household-files` (maks 10 MB; PDF/JPEG/PNG/WebP). Struktur path:
--     {household_id}/{area}/...                       area: assets | children
--     {household_id}/health/{user_id}/...             area health: per pemilik
-- Akses ditentukan path (RLS pada storage.objects), bukan sekadar UI:
--   * assets/children : anggota household boleh baca/tulis/hapus.
--   * health          : tulis & hapus hanya pemilik (user_id di path = auth.uid());
--                       baca hanya pemilik, atau anggota lain bila ADA catatan kesehatan
--                       yang menunjuk path itu dan terlihat olehnya (yaitu is_shared) —
--                       RLS health_records otomatis berlaku di dalam kebijakan ini.
-- Kolom penunjuk berkas dibatasi agar hanya menunjuk path di household sendiri.
-- Berkas yang tertinggal (orphan) bila baris dihapus lewat cascade tidak dibersihkan otomatis.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('household-files', 'household-files', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- household_id dari path; NULL bila folder pertama bukan UUID.
create or replace function private.path_household(p_name text)
returns uuid language sql immutable set search_path = '' as $$
  select case when (storage.foldername(p_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then ((storage.foldername(p_name))[1])::uuid end
$$;
revoke all on function private.path_household(text) from public, anon;
grant execute on function private.path_household(text) to authenticated;

-- Pemilik path kesehatan: folder ke-3 pada {household}/health/{user}/...
create or replace function private.path_health_owner(p_name text)
returns uuid language sql immutable set search_path = '' as $$
  select case when (storage.foldername(p_name))[2] = 'health'
               and (storage.foldername(p_name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then ((storage.foldername(p_name))[3])::uuid end
$$;
revoke all on function private.path_health_owner(text) from public, anon;
grant execute on function private.path_health_owner(text) to authenticated;

drop policy if exists household_files_select on storage.objects;
drop policy if exists household_files_insert on storage.objects;
drop policy if exists household_files_delete on storage.objects;

create policy household_files_select on storage.objects for select to authenticated
  using (
    bucket_id = 'household-files'
    and (select private.is_household_member(private.path_household(name)))
    and (
      (storage.foldername(name))[2] in ('assets', 'children')
      or (
        (storage.foldername(name))[2] = 'health'
        and (
          private.path_health_owner(name) = (select auth.uid())
          or exists (select 1 from public.health_records r where r.document_path = storage.objects.name)
        )
      )
    )
  );

create policy household_files_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'household-files'
    and (select private.is_household_member(private.path_household(name)))
    and (
      (storage.foldername(name))[2] in ('assets', 'children')
      or (storage.foldername(name))[2] = 'health' and private.path_health_owner(name) = (select auth.uid())
    )
  );

create policy household_files_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'household-files'
    and (select private.is_household_member(private.path_household(name)))
    and (
      (storage.foldername(name))[2] in ('assets', 'children')
      or (storage.foldername(name))[2] = 'health' and private.path_health_owner(name) = (select auth.uid())
    )
  );

-- ---------- kolom berkas ----------
alter table public.asset_documents add column if not exists file_path text;

do $$
declare r record;
begin
  for r in select * from (values
    ('asset_documents', 'file_path', 'asset_documents_file_path_scope'),
    ('health_records', 'document_path', 'health_records_document_path_scope'),
    ('child_development_records', 'document_path', 'child_dev_document_path_scope')) as t(tbl, col, cname)
  loop
    if not exists (select 1 from pg_constraint where conname = r.cname) then
      execute format('alter table public.%I add constraint %I check (%I is null or %I like household_id::text || ''/%%'')', r.tbl, r.cname, r.col, r.col);
    end if;
  end loop;
end $$;

-- Berkas kesehatan harus berada di folder milik pemilik catatan.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'health_records_document_owner') then
    alter table public.health_records add constraint health_records_document_owner
      check (document_path is null or document_path like household_id::text || '/health/' || user_id::text || '/%');
  end if;
end $$;
