-- =============================================================================
-- 015_asset_future_schema.sql — Modul Asset & Future. Idempotent. Prasyarat: 001–014.
--
-- Investasi membedakan MODAL, TRANSAKSI, dan VALUASI (tidak ada nilai ganda tersimpan):
--   modal bersih = initial_amount + setoran − penarikan   (dividen BUKAN modal)
--   keuntungan   = nilai pasar terakhir − modal bersih + dividen
-- semuanya dihitung view v_investment_summary. Inventaris barang tetap di tabel
-- `assets` (modul Household); di sini hanya dokumen yang boleh menautkannya.
-- asset_documents: created_by berfungsi sebagai pencatat (uploaded_by pada spesifikasi);
-- storage_path hanya referensi lokasi berkas (belum ada fitur unggah).
-- =============================================================================

create table if not exists public.investments (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  name            text not null check (length(btrim(name)) > 0),
  investment_type text not null default 'other' check (investment_type in ('mutual_fund', 'stock', 'gold', 'bond', 'deposit', 'crypto', 'property', 'other')),
  provider        text,
  owner_id        uuid references public.profiles (user_id) on delete set null,
  initial_amount  numeric(15,2) not null default 0 check (initial_amount >= 0),
  purchase_date   date,
  status          text not null default 'active' check (status in ('active', 'sold', 'closed')),
  notes           text,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (household_id, id)
);

create table if not exists public.investment_transactions (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  investment_id    uuid not null,
  transaction_type text not null check (transaction_type in ('deposit', 'withdrawal', 'dividend')),
  amount           numeric(15,2) not null check (amount > 0),
  transaction_date date not null default current_date,
  units            numeric(20,8) check (units is null or units >= 0),
  notes            text,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (household_id, investment_id) references public.investments (household_id, id) on delete cascade
);
create index if not exists investment_tx_inv_idx on public.investment_transactions (investment_id, transaction_date desc);

create table if not exists public.investment_valuations (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  investment_id  uuid not null,
  valuation_date date not null default current_date,
  market_value   numeric(15,2) not null check (market_value >= 0),
  notes          text,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  foreign key (household_id, investment_id) references public.investments (household_id, id) on delete cascade
);
create index if not exists investment_val_inv_idx on public.investment_valuations (investment_id, valuation_date desc);

create table if not exists public.future_plans (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  title          text not null check (length(btrim(title)) > 0),
  category       text,
  description    text,
  target_amount  numeric(15,2) check (target_amount is null or target_amount > 0),
  current_amount numeric(15,2) not null default 0 check (current_amount >= 0),
  target_date    date,
  status         text not null default 'planning' check (status in ('planning', 'saving', 'achieved', 'cancelled')),
  family_goal_id uuid,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (household_id, family_goal_id) references public.family_goals (household_id, id) on delete set null (family_goal_id)
);

create table if not exists public.asset_documents (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null default private.current_household_id() references public.households (id) on delete cascade,
  asset_id      uuid,
  document_name text not null check (length(btrim(document_name)) > 0),
  document_type text,
  storage_path  text,
  expiry_date   date,
  notes         text,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (household_id, asset_id) references public.assets (household_id, id) on delete set null (asset_id)
);
create index if not exists asset_documents_expiry_idx on public.asset_documents (household_id, expiry_date);

call private.apply_household_rls('public.investments');
call private.apply_household_rls('public.investment_transactions');
call private.apply_household_rls('public.investment_valuations');
call private.apply_household_rls('public.future_plans');
call private.apply_household_rls('public.asset_documents');
call private.apply_updated_at('public.investments');
call private.apply_updated_at('public.future_plans');
call private.apply_updated_at('public.asset_documents');

create or replace view public.v_investment_summary
with (security_invoker = true) as
select
  i.id as investment_id, i.household_id, i.name, i.investment_type, i.provider, i.owner_id, i.status, i.purchase_date,
  i.initial_amount
    + coalesce(sum(t.amount) filter (where t.transaction_type = 'deposit'), 0)
    - coalesce(sum(t.amount) filter (where t.transaction_type = 'withdrawal'), 0) as net_invested,
  coalesce(sum(t.amount) filter (where t.transaction_type = 'dividend'), 0) as dividends,
  v.market_value as latest_value,
  v.valuation_date as latest_valuation_date,
  case when v.market_value is null then null
       else v.market_value
            - (i.initial_amount
               + coalesce(sum(t.amount) filter (where t.transaction_type = 'deposit'), 0)
               - coalesce(sum(t.amount) filter (where t.transaction_type = 'withdrawal'), 0))
            + coalesce(sum(t.amount) filter (where t.transaction_type = 'dividend'), 0) end as gain
from public.investments i
left join public.investment_transactions t on t.investment_id = i.id
left join lateral (
  select market_value, valuation_date from public.investment_valuations x
  where x.investment_id = i.id order by x.valuation_date desc, x.created_at desc limit 1
) v on true
group by i.id, v.market_value, v.valuation_date;

create or replace view public.v_future_plan_progress
with (security_invoker = true) as
select p.id as plan_id, p.household_id, p.title, p.category, p.target_amount, p.current_amount, p.target_date, p.status, p.family_goal_id,
       case when p.target_amount is null then null else round(least(p.current_amount / p.target_amount * 100, 100), 1) end as progress_pct
from public.future_plans p;

revoke all on public.v_investment_summary, public.v_future_plan_progress from anon, authenticated;
grant select on public.v_investment_summary, public.v_future_plan_progress to authenticated;
