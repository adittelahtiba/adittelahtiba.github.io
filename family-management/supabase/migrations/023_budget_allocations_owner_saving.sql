-- =============================================================================
-- 023_budget_allocations_owner_saving.sql — Alokasi per pemilik, kategori Tabungan,
-- dan tautan transaksi/transfer ke alokasi. Idempotent. Prasyarat: 003 dan sebelumnya.
--
--  * budget_allocations.owner_id : pemilik alokasi (NULL = Bersama). Satu kategori boleh
--    dialokasikan terpisah untuk tiap pemilik pada anggaran yang sama.
--  * transaction_categories.type : ditambah 'saving' (tabungan). Kategori tabungan dipakai
--    pada TRANSFER antar akun; jumlahnya dihitung sebagai "terpakai" pada alokasi.
--  * transactions.allocation_id / account_transfers.{category_id, allocation_id}:
--    alokasi menentukan kategori; tanggal harus berada dalam rentang anggaran.
--  * v_budget_progress : "terpakai" dihitung per alokasi (transaksi + transfer yang ditautkan).
--    Transaksi/transfer tanpa tautan tetap dihitung bila kategorinya hanya punya SATU alokasi
--    pada anggaran itu (perilaku lama tetap berjalan).
-- =============================================================================

-- ---------- kategori: tambah 'saving' ----------
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.transaction_categories'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%type%in%'
  loop
    execute format('alter table public.transaction_categories drop constraint %I', c);
  end loop;
  alter table public.transaction_categories add constraint transaction_categories_type_check check (type in ('income', 'expense', 'saving'));
end $$;

-- ---------- alokasi: pemilik ----------
alter table public.budget_allocations add column if not exists owner_id uuid references public.profiles (user_id) on delete set null;

do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.budget_allocations'::regclass and contype = 'u' and conname = 'budget_allocations_budget_id_category_id_key'
  loop
    execute format('alter table public.budget_allocations drop constraint %I', c);
  end loop;
  if not exists (select 1 from pg_constraint where conname = 'budget_allocations_household_id_id_key') then
    alter table public.budget_allocations add constraint budget_allocations_household_id_id_key unique (household_id, id);
  end if;
end $$;

create unique index if not exists budget_allocations_budget_category_owner_uq
  on public.budget_allocations (budget_id, category_id, coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists budget_allocations_owner_idx on public.budget_allocations (owner_id);

-- ---------- tautan ke alokasi ----------
alter table public.transactions     add column if not exists allocation_id uuid;
alter table public.account_transfers add column if not exists category_id   uuid;
alter table public.account_transfers add column if not exists allocation_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_allocation_fk') then
    alter table public.transactions add constraint transactions_allocation_fk
      foreign key (household_id, allocation_id) references public.budget_allocations (household_id, id) on delete set null (allocation_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'account_transfers_category_fk') then
    alter table public.account_transfers add constraint account_transfers_category_fk
      foreign key (household_id, category_id) references public.transaction_categories (household_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'account_transfers_allocation_fk') then
    alter table public.account_transfers add constraint account_transfers_allocation_fk
      foreign key (household_id, allocation_id) references public.budget_allocations (household_id, id) on delete set null (allocation_id);
  end if;
end $$;
create index if not exists transactions_allocation_idx on public.transactions (allocation_id);
create index if not exists account_transfers_allocation_idx on public.account_transfers (allocation_id);
create index if not exists account_transfers_category_idx on public.account_transfers (category_id);

-- ---------- validasi transaksi ----------
-- Alokasi hanya untuk pengeluaran; kategori diisi otomatis dari alokasi; tanggal dalam rentang anggaran.
create or replace function private.validate_transaction_allocation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_cat uuid; v_start date; v_end date;
begin
  if new.allocation_id is null then return new; end if;
  if new.transaction_type <> 'expense' then
    raise exception 'Alokasi anggaran hanya dapat dipakai untuk pengeluaran.' using errcode = '23514';
  end if;
  select al.category_id, b.start_date, b.end_date into v_cat, v_start, v_end
  from public.budget_allocations al join public.budgets b on b.id = al.budget_id
  where al.id = new.allocation_id and al.household_id = new.household_id;
  if v_cat is null then raise exception 'Alokasi tidak ditemukan.' using errcode = '23503'; end if;
  if new.category_id is null then new.category_id := v_cat;
  elsif new.category_id <> v_cat then
    raise exception 'Kategori transaksi tidak sama dengan kategori alokasi.' using errcode = '23514';
  end if;
  if new.transaction_date < v_start or new.transaction_date > v_end then
    raise exception 'Tanggal transaksi di luar rentang anggaran alokasi ini.' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists validate_allocation on public.transactions;
create trigger validate_allocation
  before insert or update of allocation_id, category_id, transaction_type, transaction_date on public.transactions
  for each row execute function private.validate_transaction_allocation();   -- (dijalankan sebelum validate_category: urutan nama)

-- ---------- validasi transfer ----------
create or replace function private.validate_transfer_saving()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_cat uuid; v_start date; v_end date; v_type text;
begin
  if new.allocation_id is not null then
    select al.category_id, b.start_date, b.end_date into v_cat, v_start, v_end
    from public.budget_allocations al join public.budgets b on b.id = al.budget_id
    where al.id = new.allocation_id and al.household_id = new.household_id;
    if v_cat is null then raise exception 'Alokasi tidak ditemukan.' using errcode = '23503'; end if;
    if new.category_id is null then new.category_id := v_cat;
    elsif new.category_id <> v_cat then
      raise exception 'Kategori transfer tidak sama dengan kategori alokasi.' using errcode = '23514';
    end if;
    if new.transfer_date < v_start or new.transfer_date > v_end then
      raise exception 'Tanggal transfer di luar rentang anggaran alokasi ini.' using errcode = '23514';
    end if;
  end if;
  if new.category_id is not null then
    select c.type into v_type from public.transaction_categories c where c.id = new.category_id and c.household_id = new.household_id;
    if v_type is distinct from 'saving' then
      raise exception 'Transfer hanya dapat memakai kategori Tabungan.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists validate_saving on public.account_transfers;
create trigger validate_saving
  before insert or update of category_id, allocation_id, transfer_date on public.account_transfers
  for each row execute function private.validate_transfer_saving();

-- ---------- progres anggaran per alokasi ----------
-- Kolom lama dipertahankan di urutan semula; kolom baru ditambahkan di akhir.
create or replace view public.v_budget_progress
with (security_invoker = true) as
select
  b.id as budget_id,
  b.household_id,
  b.name as budget_name,
  b.start_date,
  b.end_date,
  b.status,
  al.category_id,
  al.allocated_amount,
  coalesce((select sum(t.amount) from public.transactions t
            where t.allocation_id = al.id and t.transaction_date between b.start_date and b.end_date), 0)
  + coalesce((select sum(x.amount) from public.account_transfers x
              where x.allocation_id = al.id and x.transfer_date between b.start_date and b.end_date), 0)
  + case when (select count(*) from public.budget_allocations o where o.budget_id = al.budget_id and o.category_id = al.category_id) = 1
      then coalesce((select sum(t.amount) from public.transactions t
                     where t.household_id = b.household_id and t.category_id = al.category_id and t.allocation_id is null
                       and t.transaction_type = 'expense' and t.transaction_date between b.start_date and b.end_date), 0)
         + coalesce((select sum(x.amount) from public.account_transfers x
                     where x.household_id = b.household_id and x.category_id = al.category_id and x.allocation_id is null
                       and x.transfer_date between b.start_date and b.end_date), 0)
      else 0 end
  as spent_amount,
  al.id as allocation_id,
  al.owner_id,
  b.period_type
from public.budgets b
join public.budget_allocations al on al.budget_id = b.id;

grant select on public.v_budget_progress to authenticated;
