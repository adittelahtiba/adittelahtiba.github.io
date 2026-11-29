-- =============================================================================
-- 017_notifications.sql — Notifikasi (lonceng, push, email). Idempotent. Prasyarat: 001–016.
--
--  * notifications          : daftar notifikasi per penerima; klien hanya boleh baca, tandai dibaca
--                             (kolom read_at) dan hapus miliknya. Pembuatan HANYA lewat fungsi server.
--  * private.build_notifications(): memindai tenggat/jadwal semua modul dan membuat notifikasi
--                             "besok", "hari ini", dan "terlambat" (maks. 30 hari ke belakang) untuk
--                             anggota household. Idempoten lewat dedupe_key (tabel:id:tanggal:jenis).
--                             Data kesehatan HANYA untuk pemiliknya.
--  * refresh_my_notifications(): dipanggil aplikasi untuk household pengguna (tanpa perlu cron).
--  * push_subscriptions / notification_preferences: untuk Web Push dan ringkasan email (Edge Function).
--  * pg_cron (jika tersedia) menjalankan pembuatan notifikasi tiap jam.
-- =============================================================================

create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('soon', 'today', 'overdue', 'info')),
  module       text not null,
  title        text not null,
  body         text,
  due_date     date,
  dedupe_key   text not null,
  read_at      timestamptz,
  pushed_at    timestamptz,
  created_at   timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unpushed_idx on public.notifications (created_at) where pushed_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
drop policy if exists notifications_select on public.notifications;
drop policy if exists notifications_update on public.notifications;
drop policy if exists notifications_delete on public.notifications;
create policy notifications_select on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

create table if not exists public.notification_preferences (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  push_enabled  boolean not null default true,
  email_enabled boolean not null default false,
  updated_at    timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon, authenticated;
grant select, insert, update on public.notification_preferences to authenticated;
drop policy if exists notification_preferences_select on public.notification_preferences;
drop policy if exists notification_preferences_insert on public.notification_preferences;
drop policy if exists notification_preferences_update on public.notification_preferences;
create policy notification_preferences_select on public.notification_preferences for select to authenticated using (user_id = (select auth.uid()));
create policy notification_preferences_insert on public.notification_preferences for insert to authenticated with check (user_id = (select auth.uid()));
create policy notification_preferences_update on public.notification_preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
drop policy if exists push_subscriptions_select on public.push_subscriptions;
drop policy if exists push_subscriptions_delete on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy push_subscriptions_delete on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

-- Daftarkan perangkat ini ke pengguna yang sedang login. Lewat fungsi (bukan INSERT langsung)
-- karena endpoint yang sama dapat berpindah pemilik bila akun berganti di perangkat yang sama.
create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Tidak terautentikasi.' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'Data langganan tidak valid.' using errcode = '23514';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values ((select auth.uid()), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end;
$$;
revoke all on function public.register_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, text) to authenticated;

-- ---------- tanggal tahunan berikutnya (29 Feb dirayakan 28 Feb pada tahun non-kabisat) ----------
create or replace function private.next_annual(p_date date, p_from date)
returns date language plpgsql immutable set search_path = '' as $$
declare
  y int := extract(year from p_from)::int;
  m int := extract(month from p_date)::int;
  d int := extract(day from p_date)::int;
  c date;
begin
  for i in 0..1 loop
    c := make_date(y + i, m, least(d, extract(day from (make_date(y + i, m, 1) + interval '1 month - 1 day'))::int));
    if c >= p_from then return c; end if;
  end loop;
  return c;
end;
$$;

-- ---------- pembuat notifikasi ----------
create or replace function private.build_notifications(p_household uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  s       record;
  v_sql   text;
  v_total integer := 0;
  v_n     integer;
begin
  for s in
    select * from (values
      -- kind, module, label, tabel, kolom tanggal, kolom judul, kolom status, daftar status, timestamptz?, khusus pemilik?
      ('deadline', 'household',      'Tugas rumah',        'household_tasks',        'due_date',                'title',         'status', array['todo','in_progress'],                              false, false),
      ('deadline', 'household',      'Perawatan',          'maintenance_schedules',  'scheduled_date',          'title',         'status', array['scheduled','in_progress'],                         false, false),
      ('deadline', 'family-meeting', 'Tindak lanjut rapat','action_items',           'due_date',                'title',         'status', array['todo','in_progress'],                              false, false),
      ('deadline', 'risk',           'Mitigasi risiko',    'risk_mitigations',       'target_date',             'action_title',  'status', array['planned','in_progress'],                           false, false),
      ('deadline', 'risk',           'Tinjau risiko',      'risk_register',          'review_date',             'title',         'status', array['identified','mitigating','monitoring','accepted'], false, false),
      ('deadline', 'financial',      'Kewajiban',          'financial_obligations',  'due_date',                'name',          'status', array['active','overdue'],                                false, false),
      ('deadline', 'purchasing',     'Rencana beli',       'purchase_requests',      'preferred_purchase_date', 'title',         'status', array['approved','scheduled'],                            false, false),
      ('deadline', 'schedule',       'Milestone',          'future_milestones',      'target_date',             'title',         'status', array['planned','in_progress'],                           false, false),
      ('deadline', 'schedule',       'Target keluarga',    'family_goals',           'target_date',             'title',         'status', array['not_started','in_progress'],                       false, false),
      ('deadline', 'career',         'Target karier',      'career_goals',           'target_date',             'title',         'status', array['active'],                                          false, false),
      ('deadline', 'career',         'Pembelajaran',       'learning_activities',    'end_date',                'title',         'status', array['planned','in_progress'],                           false, false),
      ('deadline', 'parenting',      'Rencana parenting',  'parenting_plans',        'target_date',             'title',         'status', array['planned','in_progress'],                           false, false),
      ('deadline', 'assets-future',  'Rencana masa depan', 'future_plans',           'target_date',             'title',         'status', array['planning','saving'],                               false, false),
      ('deadline', 'assets-future',  'Dokumen aset',       'asset_documents',        'expiry_date',             'document_name', null,     null::text[],                                             false, false),
      ('today',    'spiritual',      'Ibadah',             'spiritual_activities',   'activity_date',           'activity_name', 'status', array['planned'],                                         false, false),
      ('today',    'parenting',      'Aktivitas parenting','parenting_activities',   'activity_date',           'title',         'status', array['planned'],                                         false, false),
      ('today',    'schedule',       'Agenda',             'family_events',          'start_at',                'title',         'status', array['planned','confirmed'],                             true,  false),
      ('today',    'family-meeting', 'Rapat keluarga',     'family_meetings',        'meeting_date',            'title',         'status', array['planned'],                                         true,  false),
      ('today',    'family-social',  'Kegiatan sosial',    'social_activities',      'event_date',              'title',         'status', array['planned'],                                         true,  false),
      ('today',    'health',         'Jadwal kesehatan',   'health_schedules',       'scheduled_at',            'title',         'status', array['scheduled'],                                       true,  true),
      ('today',    'health',         'Janji temu',         'health_appointments',    'appointment_date',        'provider_name', 'status', array['scheduled'],                                       true,  true)
    ) as t(kind, module, label, tbl, datecol, titlecol, statuscol, statuses, is_ts, owner_only)
  loop
    v_sql := format($q$
      insert into public.notifications (household_id, user_id, kind, module, title, body, due_date, dedupe_key)
      select b.household_id, m.user_id, b.kind, %1$L, %2$L || ': ' || b.item_title,
             case b.kind when 'soon' then 'Besok' when 'today' then 'Hari ini' else 'Terlambat ' || (%3$L::date - b.d) || ' hari' end,
             b.d, %4$L || ':' || b.id || ':' || b.d || ':' || b.kind
      from (
        select a.*, case when a.d = %3$L::date + 1 then 'soon' when a.d = %3$L::date then 'today' else 'overdue' end as kind
        from (
          select t.id, t.household_id, t.%5$I::text as item_title, %6$s as d, %7$s as owner_id
          from public.%4$I t
          where %8$s and (%9$L::uuid is null or t.household_id = %9$L::uuid)
        ) a
        where a.d between %3$L::date - %10$s and %3$L::date + 1
      ) b
      join public.household_members m on m.household_id = b.household_id and (b.owner_id is null or m.user_id = b.owner_id)
      on conflict (user_id, dedupe_key) do nothing$q$,
      s.module,                                                                    -- 1
      s.label,                                                                     -- 2
      v_today,                                                                     -- 3
      s.tbl,                                                                       -- 4
      s.titlecol,                                                                  -- 5
      case when s.is_ts then format('(t.%I at time zone ''Asia/Jakarta'')::date', s.datecol) else format('t.%I', s.datecol) end, -- 6
      case when s.owner_only then 't.user_id' else 'null::uuid' end,               -- 7
      case when s.statuses is null then 'true' else format('t.%I = any (%L::text[])', s.statuscol, s.statuses::text) end,       -- 8
      p_household,                                                                 -- 9
      case when s.kind = 'deadline' then '30' else '0' end                         -- 10
    );
    execute v_sql;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;

  -- Tanggal penting (ulang tahun dll.): hanya "besok" dan "hari ini".
  insert into public.notifications (household_id, user_id, kind, module, title, body, due_date, dedupe_key)
  select b.household_id, m.user_id, b.kind, 'family-social', 'Tanggal penting: ' || b.title,
         case b.kind when 'soon' then 'Besok' else 'Hari ini' end, b.d, 'important_dates:' || b.id || ':' || b.d || ':' || b.kind
  from (
    select a.*, case when a.d = v_today then 'today' else 'soon' end as kind
    from (
      select i.id, i.household_id, i.title, case when i.recurring_yearly then private.next_annual(i.date, v_today) else i.date end as d
      from public.important_dates i
      where p_household is null or i.household_id = p_household
    ) a
    where a.d between v_today and v_today + 1
  ) b
  join public.household_members m on m.household_id = b.household_id
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  if p_household is null then
    delete from public.notifications where created_at < now() - interval '60 days';
  end if;
  return v_total;
end;
$$;
revoke all on function private.build_notifications(uuid) from public, anon, authenticated;

-- Dipanggil aplikasi: hanya household milik pengguna.
create or replace function public.refresh_my_notifications()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_hh uuid;
begin
  if (select auth.uid()) is null then raise exception 'Tidak terautentikasi.' using errcode = '42501'; end if;
  v_hh := private.current_household_id();
  if v_hh is null then return 0; end if;
  return private.build_notifications(v_hh);
end;
$$;
revoke all on function public.refresh_my_notifications() from public, anon;
grant execute on function public.refresh_my_notifications() to authenticated;

-- Dipanggil Edge Function (service_role) untuk semua household.
create or replace function public.generate_notifications_all()
returns integer language sql security definer set search_path = '' as $$ select private.build_notifications(null) $$;
revoke all on function public.generate_notifications_all() from public, anon, authenticated;
grant execute on function public.generate_notifications_all() to service_role;

-- ---------- penjadwalan (opsional: hanya bila pg_cron tersedia) ----------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('build-notifications', '5 * * * *', 'select private.build_notifications()');
  else
    raise notice 'pg_cron tidak tersedia: notifikasi tetap dibuat saat aplikasi dibuka (refresh_my_notifications).';
  end if;
exception when others then
  raise notice 'Penjadwalan pg_cron dilewati (%): aktifkan ekstensi pg_cron di Dashboard lalu jalankan ulang migration ini.', sqlerrm;
end $$;
