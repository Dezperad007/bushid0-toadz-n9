-- Applied 2026-10-31: widen token_claims.amount so fractional TABOSHI/PATIENCE amounts are not stored as 0.
create table if not exists public.token_claims_backup_20261031 as select * from public.token_claims;
alter table public.token_claims_backup_20261031 enable row level security;
alter table public.token_claims alter column amount type numeric using amount::numeric;
