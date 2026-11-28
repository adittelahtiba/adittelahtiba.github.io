-- =============================================================================
-- 004_purchasing_schema.sql — Modul Purchasing.
-- Idempotent. Prasyarat: 001–003 (butuh PostgreSQL 15+ untuk ON DELETE SET NULL (kolom);
-- Supabase memenuhi ini).
--
-- Relasi:
--   purchase_requests 1—* purchase_items, 1—* purchase_alternatives
--   purchase_requests *—1 transactions (pembayaran aktual, opsional, dua arah)
-- Menghapus transaksi/permintaan TIDAK memblokir pihak lain: tautan di-NULL-kan.
-- =============================================================================

create table if not exists public.purchase_requests (
  id                      uuid primary key default gen_random_uuid(),
  household_id            uuid not null default private.current_household_id()
                            references public.households (id) on delete cascade,
  title                   text not null check (length(btrim(title)) > 0),
  description             text,
  category_id             uuid,
  requested_by            uuid default auth.uid() references public.profiles (user_id) on delete set null,
  estimated_price         numeric(15,2) check (estimated_price >= 0),
  actual_price            numeric(15,2) check (actual_price >= 0),
  priority                text not null default 'medium' check (priority in ('critical', 'high', 'medium', 'low')),
  urgency                 text not null default 'later'  check (urgency in ('immediate', 'soon', 'later')),
  status                  text not null default 'requested' check (status in
                            ('requested', 'under_review', 'approved', 'waiting_budget', 'scheduled', 'purchased', 'rejected', 'cancelled')),
  preferred_purchase_date date,
  approved_at             timestamptz,
  purchased_at            timestamptz,
  transaction_id          uuid,
  notes                   text,
  created_by              uuid default auth.uid() references auth.users (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (household_id, id),
  foreign key (household_id, category_id)    references public.transaction_categories (household_id, id),
  foreign key (household_id, transaction_id) references public.transactions (household_id, id)
    on delete set null (transaction_id)
);

create unique index if not exists purchase_requests_transaction_uidx
  on public.purchase_requests (transaction_id) where transaction_id is not null;
create index if not exists purchase_requests_household_status_idx on public.purchase_requests (household_id, status);
create index if not exists purchase_requests_priority_idx on public.purchase_requests (household_id, priority, urgency);
create index if not exists purchase_requests_category_idx on public.purchase_requests (category_id);

-- Sisi sebaliknya: transactions.purchase_request_id (kolom sudah ada sejak migration 003).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_purchase_request_fk') then
    alter table public.transactions
      add constraint transactions_purchase_request_fk
      foreign key (household_id, purchase_request_id)
      references public.purchase_requests (household_id, id)
      on delete set null (purchase_request_id);
  end if;
end $$;
create index if not exists transactions_purchase_request_idx on public.transactions (purchase_request_id);

-- Isi approved_at / purchased_at otomatis saat status berubah.
create or replace function private.purchase_status_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'approved' and new.approved_at is null then
    new.approved_at := now();
  end if;
  if new.status = 'purchased' and new.purchased_at is null then
    new.purchased_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists purchase_status_timestamps on public.purchase_requests;
create trigger purchase_status_timestamps
  before insert or update of status on public.purchase_requests
  for each row execute function private.purchase_status_timestamps();

create table if not exists public.purchase_items (
  id                   uuid primary key default gen_random_uuid(),
  household_id         uuid not null default private.current_household_id()
                         references public.households (id) on delete cascade,
  purchase_request_id  uuid not null,
  item_name            text not null check (length(btrim(item_name)) > 0),
  quantity             numeric(10,2) not null default 1 check (quantity > 0),
  unit                 text,
  estimated_unit_price numeric(15,2) check (estimated_unit_price >= 0),
  actual_unit_price    numeric(15,2) check (actual_unit_price >= 0),
  notes                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (household_id, purchase_request_id)
    references public.purchase_requests (household_id, id) on delete cascade
);
create index if not exists purchase_items_request_idx on public.purchase_items (purchase_request_id);

create table if not exists public.purchase_alternatives (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null default private.current_household_id()
                        references public.households (id) on delete cascade,
  purchase_request_id uuid not null,
  product_name        text not null check (length(btrim(product_name)) > 0),
  brand               text,
  store_name          text,
  price               numeric(15,2) check (price >= 0),
  product_url         text check (product_url is null or product_url ~* '^https?://'),
  is_selected         boolean not null default false,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (household_id, purchase_request_id)
    references public.purchase_requests (household_id, id) on delete cascade
);
create index if not exists purchase_alternatives_request_idx on public.purchase_alternatives (purchase_request_id);
-- Maksimal satu alternatif terpilih per permintaan.
create unique index if not exists purchase_alternatives_one_selected_uidx
  on public.purchase_alternatives (purchase_request_id) where is_selected;

call private.apply_household_rls('public.purchase_requests');
call private.apply_household_rls('public.purchase_items');
call private.apply_household_rls('public.purchase_alternatives');
call private.apply_updated_at('public.purchase_requests');
call private.apply_updated_at('public.purchase_items');
call private.apply_updated_at('public.purchase_alternatives');

-- -----------------------------------------------------------------------------
-- Tandai dibeli (atomik): ubah status + (opsional) catat transaksi pengeluaran
-- dan tautkan keduanya dalam SATU transaksi database.
-- SECURITY INVOKER: seluruh RLS tetap berlaku sebagai pengguna pemanggil.
-- Pesan error berbahasa Indonesia agar bisa ditampilkan langsung di UI.
-- -----------------------------------------------------------------------------
create or replace function public.mark_purchase_purchased(
  p_request_id    uuid,
  p_actual_price  numeric,
  p_purchase_date date default current_date,
  p_account_id    uuid default null,
  p_category_id   uuid default null
)
returns public.purchase_requests
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_req   public.purchase_requests;
  v_tx_id uuid;
begin
  if p_actual_price is null or p_actual_price <= 0 then
    raise exception 'Harga aktual harus lebih dari 0.' using errcode = '23514';
  end if;

  select * into v_req from public.purchase_requests where id = p_request_id for update;
  if not found then
    raise exception 'Permintaan pembelian tidak ditemukan.' using errcode = 'P0002';
  end if;
  if v_req.status in ('purchased', 'rejected', 'cancelled') then
    raise exception 'Permintaan ini sudah berstatus final dan tidak dapat ditandai dibeli.' using errcode = 'P0001';
  end if;

  if p_account_id is not null then
    insert into public.transactions
      (account_id, category_id, transaction_type, amount, transaction_date, description, purchase_request_id)
    values
      (p_account_id, coalesce(p_category_id, v_req.category_id), 'expense', p_actual_price,
       coalesce(p_purchase_date, current_date), v_req.title, v_req.id)
    returning id into v_tx_id;
  end if;

  update public.purchase_requests
     set status         = 'purchased',
         actual_price   = p_actual_price,
         purchased_at   = (coalesce(p_purchase_date, current_date)::timestamp at time zone 'Asia/Jakarta'),
         transaction_id = v_tx_id
   where id = v_req.id
  returning * into v_req;

  return v_req;
end;
$$;

revoke all on function public.mark_purchase_purchased(uuid, numeric, date, uuid, uuid) from public, anon;
grant execute on function public.mark_purchase_purchased(uuid, numeric, date, uuid, uuid) to authenticated;
