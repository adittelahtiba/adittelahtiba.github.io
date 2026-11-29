-- =============================================================================
-- 008_family_meeting_schema.sql — Modul Family Meeting & Evaluation.
-- Idempotent. Prasyarat: 001–007.
--
-- Alur: family_meetings → meeting_agendas → meeting_decisions → action_items.
-- relationship_checkins bersifat PRIVAT: hanya pemilik yang bisa membaca, kecuali
-- pemilik sendiri menandai is_shared = true (persetujuan eksplisit).
-- Catatan jujur: privasi ini ditegakkan di level aplikasi/RLS; administrator project
-- Supabase (pemegang service_role / akses dashboard) tetap secara teknis dapat membaca.
-- =============================================================================

create table if not exists public.family_meetings (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id()
                 references public.households (id) on delete cascade,
  title        text not null check (length(btrim(title)) > 0),
  meeting_type text not null default 'weekly' check (meeting_type in ('weekly', 'monthly', 'annual', 'ad_hoc')),
  meeting_date timestamptz not null,
  end_at       timestamptz,
  location     text,
  status       text not null default 'planned' check (status in ('planned', 'completed', 'cancelled')),
  summary      text,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, id),
  check (end_at is null or end_at >= meeting_date)
);
create index if not exists family_meetings_date_idx on public.family_meetings (household_id, meeting_date desc);

create table if not exists public.meeting_agendas (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id()
                     references public.households (id) on delete cascade,
  meeting_id       uuid not null,
  title            text not null check (length(btrim(title)) > 0),
  category         text,
  priority         text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  discussion_notes text,
  status           text not null default 'pending' check (status in ('pending', 'discussed', 'deferred')),
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (household_id, id),
  unique (household_id, meeting_id, id),
  foreign key (household_id, meeting_id) references public.family_meetings (household_id, id) on delete cascade
);
create index if not exists meeting_agendas_meeting_idx on public.meeting_agendas (meeting_id, sort_order);

create table if not exists public.meeting_decisions (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null default private.current_household_id()
                        references public.households (id) on delete cascade,
  meeting_id          uuid not null,
  agenda_id           uuid,
  title               text not null check (length(btrim(title)) > 0),
  description         text,
  reason              text,
  decision_date       date not null default current_date,
  status              text not null default 'decided' check (status in ('decided', 'in_progress', 'implemented', 'revisited', 'cancelled')),
  responsible_user_id uuid references public.profiles (user_id) on delete set null,
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, meeting_id) references public.family_meetings (household_id, id) on delete cascade,
  -- agenda harus milik rapat yang sama
  foreign key (household_id, meeting_id, agenda_id)
    references public.meeting_agendas (household_id, meeting_id, id) on delete set null (agenda_id)
);
create index if not exists meeting_decisions_meeting_idx on public.meeting_decisions (meeting_id);

create table if not exists public.action_items (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id()
                 references public.households (id) on delete cascade,
  meeting_id   uuid,
  decision_id  uuid,
  title        text not null check (length(btrim(title)) > 0),
  description  text,
  assigned_to  uuid references public.profiles (user_id) on delete set null,
  priority     text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  due_date     date,
  status       text not null default 'todo' check (status in ('todo', 'in_progress', 'done', 'cancelled')),
  completed_at timestamptz,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, meeting_id)  references public.family_meetings (household_id, id) on delete set null (meeting_id),
  foreign key (household_id, decision_id) references public.meeting_decisions (household_id, id) on delete set null (decision_id)
);
create index if not exists action_items_status_due_idx on public.action_items (household_id, status, due_date);
create index if not exists action_items_meeting_idx on public.action_items (meeting_id);
create index if not exists action_items_decision_idx on public.action_items (decision_id);

drop trigger if exists task_completed_at on public.action_items;
create trigger task_completed_at
  before insert or update of status on public.action_items
  for each row execute function private.task_completed_at();

create table if not exists public.relationship_checkins (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null default private.current_household_id()
                       references public.households (id) on delete cascade,
  user_id            uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
  checkin_date       date not null default current_date,
  mood               text check (mood in ('very_good', 'good', 'neutral', 'low', 'very_low')),
  satisfaction_score integer check (satisfaction_score between 1 and 5),
  appreciation       text,
  concerns           text,
  expectations       text,
  notes              text,
  is_shared          boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists relationship_checkins_user_idx on public.relationship_checkins (user_id, checkin_date desc);

create table if not exists public.family_reviews (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null default private.current_household_id()
                      references public.households (id) on delete cascade,
  review_type       text not null default 'monthly' check (review_type in ('monthly', 'quarterly', 'annual')),
  period_start      date not null,
  period_end        date not null,
  achievements      text,
  challenges        text,
  improvements      text,
  next_period_goals text,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (period_end >= period_start)
);
create index if not exists family_reviews_period_idx on public.family_reviews (household_id, period_start desc);

-- ---------- RLS: tabel bersama ----------
call private.apply_household_rls('public.family_meetings');
call private.apply_household_rls('public.meeting_agendas');
call private.apply_household_rls('public.meeting_decisions');
call private.apply_household_rls('public.action_items');
call private.apply_household_rls('public.family_reviews');
call private.apply_updated_at('public.family_meetings');
call private.apply_updated_at('public.meeting_agendas');
call private.apply_updated_at('public.meeting_decisions');
call private.apply_updated_at('public.action_items');
call private.apply_updated_at('public.family_reviews');
call private.apply_updated_at('public.relationship_checkins');

-- ---------- RLS: check-in pribadi ----------
alter table public.relationship_checkins enable row level security;
revoke all on public.relationship_checkins from anon, authenticated;
grant select, insert, update, delete on public.relationship_checkins to authenticated;

drop policy if exists relationship_checkins_select on public.relationship_checkins;
drop policy if exists relationship_checkins_insert on public.relationship_checkins;
drop policy if exists relationship_checkins_update on public.relationship_checkins;
drop policy if exists relationship_checkins_delete on public.relationship_checkins;

-- Baca: milik sendiri, atau milik pasangan yang sengaja dibagikan.
create policy relationship_checkins_select on public.relationship_checkins
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (is_shared and (select private.is_household_member(household_id)))
  );
-- Tulis: hanya pemilik, dan hanya di household sendiri.
create policy relationship_checkins_insert on public.relationship_checkins
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_household_member(household_id)));
create policy relationship_checkins_update on public.relationship_checkins
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select private.is_household_member(household_id)));
create policy relationship_checkins_delete on public.relationship_checkins
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------- View ringkasan rapat ----------
create or replace view public.v_meeting_summary
with (security_invoker = true) as
select
  m.id as meeting_id,
  m.household_id,
  m.title,
  m.meeting_type,
  m.meeting_date,
  m.status,
  (select count(*) from public.meeting_agendas a where a.meeting_id = m.id)   as agenda_count,
  (select count(*) from public.meeting_decisions d where d.meeting_id = m.id) as decision_count,
  (select count(*) from public.action_items i where i.meeting_id = m.id)      as action_count,
  (select count(*) from public.action_items i where i.meeting_id = m.id and i.status in ('todo', 'in_progress')) as open_action_count
from public.family_meetings m;

revoke all on public.v_meeting_summary from anon, authenticated;
grant select on public.v_meeting_summary to authenticated;
