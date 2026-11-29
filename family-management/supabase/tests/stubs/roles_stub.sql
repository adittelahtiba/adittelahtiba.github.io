-- HANYA untuk database lokal uji. Di Supabase peran ini sudah ada.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if; end $$;
