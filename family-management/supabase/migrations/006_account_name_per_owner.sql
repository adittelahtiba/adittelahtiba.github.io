-- =============================================================================
-- 006_account_name_per_owner.sql — Nama akun boleh sama untuk pemilik berbeda.
-- Contoh: "BCA" milik Aditya dan "BCA" milik Ryka. Idempotent. Prasyarat: 003.
--
-- Aturan baru: unik per (household, nama tanpa membedakan huruf besar/kecil, pemilik).
-- NULLS NOT DISTINCT: dua akun "bersama" (tanpa pemilik) bernama sama tetap ditolak.
-- Membutuhkan PostgreSQL 15+.
-- =============================================================================
alter table public.accounts drop constraint if exists accounts_household_id_name_key;

create unique index if not exists accounts_household_name_owner_uidx
  on public.accounts (household_id, lower(btrim(name)), owner_id) nulls not distinct;
