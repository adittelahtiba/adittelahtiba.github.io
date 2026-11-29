-- =============================================================================
-- 009_risk_schema.sql — Modul Risk Management.
-- Idempotent. Prasyarat: 001–008.
--
--  * risk_register: risk_score dan risk_level adalah GENERATED COLUMN (dihitung
--    database dari likelihood × impact) sehingga tidak mungkin saling bertentangan.
--  * risk_reviews: riwayat tinjauan yang tidak bisa diubah dari frontend (hanya baca).
--    Dibuat lewat review_risk() agar previous_score/new_score selalu akurat.
-- =============================================================================

create table if not exists public.risk_register (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id()
                  references public.households (id) on delete cascade,
  title         text not null check (length(btrim(title)) > 0),
  description   text,
  category      text,
  likelihood    integer not null check (likelihood between 1 and 5),
  impact        integer not null check (impact between 1 and 5),
  risk_score    integer generated always as (likelihood * impact) stored,
  risk_level    text generated always as (
                  case when likelihood * impact >= 15 then 'critical'
                       when likelihood * impact >= 10 then 'high'
                       when likelihood * impact >= 5  then 'medium'
                       else 'low' end) stored,
  owner_id      uuid references public.profiles (user_id) on delete set null,
  status        text not null default 'identified' check (status in ('identified', 'mitigating', 'monitoring', 'accepted', 'closed')),
  identified_at date not null default current_date,
  review_date   date,
  notes         text,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (household_id, id)
);
create index if not exists risk_register_household_score_idx on public.risk_register (household_id, risk_score desc);
create index if not exists risk_register_review_idx on public.risk_register (household_id, review_date) where status <> 'closed';

create table if not exists public.risk_mitigations (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id()
                 references public.households (id) on delete cascade,
  risk_id      uuid not null,
  action_title text not null check (length(btrim(action_title)) > 0),
  description  text,
  assigned_to  uuid references public.profiles (user_id) on delete set null,
  target_date  date,
  status       text not null default 'planned' check (status in ('planned', 'in_progress', 'done', 'cancelled')),
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (household_id, risk_id) references public.risk_register (household_id, id) on delete cascade
);
create index if not exists risk_mitigations_risk_idx on public.risk_mitigations (risk_id);

drop trigger if exists task_completed_at on public.risk_mitigations;
create trigger task_completed_at
  before insert or update of status on public.risk_mitigations
  for each row execute function private.task_completed_at();

create table if not exists public.emergency_contacts (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null default private.current_household_id()
                 references public.households (id) on delete cascade,
  name         text not null check (length(btrim(name)) > 0),
  relationship text,
  phone        text not null check (length(btrim(phone)) > 0),
  contact_type text not null default 'family' check (contact_type in ('medical', 'police', 'fire', 'utility', 'insurance', 'family', 'other')),
  notes        text,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.emergency_plans (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id()
                     references public.households (id) on delete cascade,
  title            text not null check (length(btrim(title)) > 0),
  emergency_type   text,
  instructions     text not null check (length(btrim(instructions)) > 0),
  priority         text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status           text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  last_reviewed_at timestamptz,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.risk_reviews (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null default private.current_household_id()
                   references public.households (id) on delete cascade,
  risk_id        uuid not null,
  review_date    date not null default current_date,
  previous_score integer not null check (previous_score between 1 and 25),
  new_score      integer not null check (new_score between 1 and 25),
  review_notes   text,
  reviewed_by    uuid references public.profiles (user_id) on delete set null,
  created_at     timestamptz not null default now(),
  foreign key (household_id, risk_id) references public.risk_register (household_id, id) on delete cascade
);
create index if not exists risk_reviews_risk_idx on public.risk_reviews (risk_id, review_date desc);

-- ---------- RLS ----------
call private.apply_household_rls('public.risk_register');
call private.apply_household_rls('public.risk_mitigations');
call private.apply_household_rls('public.emergency_contacts');
call private.apply_household_rls('public.emergency_plans');
call private.apply_household_rls('public.risk_reviews');
call private.apply_updated_at('public.risk_register');
call private.apply_updated_at('public.risk_mitigations');
call private.apply_updated_at('public.emergency_contacts');
call private.apply_updated_at('public.emergency_plans');

-- Riwayat tinjauan: frontend hanya boleh membaca (immutable). Penulisan lewat review_risk().
revoke insert, update, delete on public.risk_reviews from authenticated;
drop policy if exists risk_reviews_insert on public.risk_reviews;
drop policy if exists risk_reviews_update on public.risk_reviews;
drop policy if exists risk_reviews_delete on public.risk_reviews;

-- ---------- View ----------
create or replace view public.v_risk_overview
with (security_invoker = true) as
select
  r.id as risk_id, r.household_id, r.title, r.category, r.likelihood, r.impact, r.risk_score, r.risk_level,
  r.owner_id, r.status, r.review_date,
  (select count(*) from public.risk_mitigations m where m.risk_id = r.id) as mitigation_count,
  (select count(*) from public.risk_mitigations m where m.risk_id = r.id and m.status = 'done') as mitigation_done_count,
  (select count(*) from public.risk_mitigations m where m.risk_id = r.id and m.status in ('planned', 'in_progress')) as mitigation_open_count
from public.risk_register r;

revoke all on public.v_risk_overview from anon, authenticated;
grant select on public.v_risk_overview to authenticated;

-- -----------------------------------------------------------------------------
-- Tinjau ulang risiko (atomik): simpan skor lama, perbarui likelihood/impact,
-- jadwalkan tinjauan berikutnya, dan catat riwayat.
-- SECURITY DEFINER karena authenticated tidak punya hak INSERT ke risk_reviews
-- (riwayat dibuat immutable). Keamanan dijaga manual: keanggotaan household
-- diperiksa eksplisit, search_path dikosongkan, EXECUTE hanya untuk authenticated,
-- dan pesan "tidak ditemukan" sama untuk risiko yang tidak ada maupun milik household lain.
-- -----------------------------------------------------------------------------
create or replace function public.review_risk(
  p_risk_id          uuid,
  p_likelihood       integer,
  p_impact           integer,
  p_notes            text default null,
  p_next_review_date date default null
)
returns public.risk_reviews
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_risk   public.risk_register;
  v_review public.risk_reviews;
begin
  if (select auth.uid()) is null then
    raise exception 'Tidak terautentikasi.' using errcode = '42501';
  end if;

  select * into v_risk from public.risk_register where id = p_risk_id for update;
  if not found or not (select private.is_household_member(v_risk.household_id)) then
    raise exception 'Risiko tidak ditemukan.' using errcode = 'P0002';
  end if;

  if p_likelihood is null or p_likelihood not between 1 and 5 or p_impact is null or p_impact not between 1 and 5 then
    raise exception 'Kemungkinan dan dampak harus bernilai 1 sampai 5.' using errcode = '23514';
  end if;

  update public.risk_register
     set likelihood = p_likelihood, impact = p_impact, review_date = p_next_review_date
   where id = v_risk.id;

  insert into public.risk_reviews (household_id, risk_id, review_date, previous_score, new_score, review_notes, reviewed_by)
  values (v_risk.household_id, v_risk.id, current_date, v_risk.risk_score, p_likelihood * p_impact,
          nullif(btrim(coalesce(p_notes, '')), ''), (select auth.uid()))
  returning * into v_review;

  return v_review;
end;
$$;

revoke all on function public.review_risk(uuid, integer, integer, text, date) from public, anon;
grant execute on function public.review_risk(uuid, integer, integer, text, date) to authenticated;
