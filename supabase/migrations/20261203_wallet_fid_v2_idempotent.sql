-- =============================================================================
-- Wallet pseudo-FID v1 -> v2 remap. IDEMPOTENT. NOT APPLIED.
-- Supersedes the MERGE section of 20261202_wallet_fid_v2.sql (same mapping,
-- same offline map builder). Safe to re-run: every step only touches rows that
-- are still on their v1 FID, and the map table is upserted.
--
-- The app (lib/resolve-wallet-fid.ts, lib/wallet-fid.ts pickWalletFid) works
-- both BEFORE and AFTER this runs: it prefers a v2 row bound to the signer,
-- then a v1 row bound to the signer (or unbound), then v2 for new wallets, and
-- never reuses a row bound to a different wallet.
--
-- Does NOT touch user_profiles_backup_20261101 or any *_backup_* table, payout
-- amounts or the distribution wallet. Balances only move with their row.
--
-- Postgres has no keccak256, so the v1->v2 map is built offline:
--   1. Run the DRY RUN block (read-only). Export query A as CSV fid,wallet_address.
--   2. node scripts/build-wallet-fid-v2-map.mjs < v1.csv > v2_map.sql
--      (rows whose fid is not the v1 hash of their wallet are left alone)
--   3. In ONE transaction: run section 1, paste v2_map.sql into section 2
--      (as INSERT ... ON CONFLICT DO NOTHING), run section 3, inspect the
--      post-checks, then COMMIT (or ROLLBACK).
-- =============================================================================

-------------------------------------------------------------------------------
-- DRY RUN (read-only). Impact counts.
-------------------------------------------------------------------------------
-- A) candidate rows to export for the map builder
-- select fid, lower(wallet_address) as wallet_address
--   from public.user_profiles
--  where fid >= 2000000 and fid < 3000000
--    and wallet_address ~* '^0x[0-9a-f]{40}$'
--  order by fid;

-- B) impact summary
select
  count(*) filter (where fid >= 2000000 and fid < 3000000)                                              as v1_band_rows,
  count(*) filter (where fid >= 2000000 and fid < 3000000 and wallet_address ~* '^0x[0-9a-f]{40}$')     as v1_rows_with_wallet_candidates,
  count(*) filter (where fid >= 2000000 and fid < 3000000 and wallet_address is null)                   as v1_rows_unbound_left_alone,
  count(*) filter (where fid >= 2000000 and fid < 3000000 and coalesce(available_points,0) > 0)         as v1_rows_with_points,
  count(*) filter (where fid >= 2000000000 and fid < 2100000000)                                        as v2_band_rows,
  count(*) filter (where fid < 2000000)                                                                 as below_2m_rows,
  max(fid) filter (where fid < 2000000)                                                                 as highest_real_fid
from public.user_profiles;

-- C) child rows that would be re-keyed with their profile (per table with a fid column)
-- select table_name from information_schema.columns
--  where table_schema = 'public' and column_name = 'fid'
--    and table_name not like '%backup%' and table_name <> 'user_profiles';

-- D) wallets on more than one profile row (resolve by hand before applying)
select count(*) as wallets_on_multiple_rows from (
  select lower(wallet_address) from public.user_profiles
   where wallet_address is not null group by 1 having count(*) > 1) s;

-------------------------------------------------------------------------------
-- APPLY (do not run until the dry run and map have been reviewed)
-------------------------------------------------------------------------------
/*
begin;

-- 1) persistent map table (idempotent)
create table if not exists public.wallet_fid_v2_map (
  old_fid integer primary key,
  new_fid integer not null unique,
  wallet  text    not null,
  applied_at timestamptz
);
alter table public.wallet_fid_v2_map enable row level security;
revoke all on public.wallet_fid_v2_map from anon, authenticated;

-- 2) paste the builder output here, made idempotent:
-- insert into public.wallet_fid_v2_map (old_fid, new_fid, wallet) values
--   (...), (...)
-- on conflict (old_fid) do nothing;

-- 3) remap, one map row at a time; skips rows already applied or no longer valid
do $$
declare m record; t record; n bigint;
begin
  for m in
    select mp.* from public.wallet_fid_v2_map mp
      join public.user_profiles o on o.fid = mp.old_fid
     where mp.applied_at is null
       and lower(o.wallet_address) = mp.wallet          -- still bound to the mapped wallet
  loop
    -- a v2 row bound to a DIFFERENT wallet: never merge, leave for manual review
    if exists (select 1 from public.user_profiles p
                where p.fid = m.new_fid and p.wallet_address is not null and lower(p.wallet_address) <> m.wallet) then
      raise notice 'SKIP % -> %: v2 row bound to another wallet', m.old_fid, m.new_fid;
      continue;
    end if;

    -- child tables keyed by fid (backup tables excluded)
    for t in
      select c.table_name from information_schema.columns c
        join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name
       where c.table_schema = 'public' and c.column_name = 'fid' and tb.table_type = 'BASE TABLE'
         and c.table_name <> 'user_profiles' and c.table_name not like '%backup%'
         and c.table_name <> 'wallet_fid_v2_map'
    loop
      begin
        execute format('update public.%I set fid = $1 where fid = $2', t.table_name) using m.new_fid, m.old_fid;
        get diagnostics n = row_count;
        if n > 0 then raise notice '% -> %: % rows in %', m.old_fid, m.new_fid, n, t.table_name; end if;
      exception when unique_violation then
        raise notice 'CONFLICT % -> % in % (left on old fid)', m.old_fid, m.new_fid, t.table_name;
      end;
    end loop;

    if exists (select 1 from public.user_profiles where fid = m.new_fid) then
      -- merge v1 into the existing (same-wallet or unbound) v2 row
      update public.user_profiles c
         set available_points = coalesce(c.available_points,0) + coalesce(o.available_points,0),
             total_points     = coalesce(c.total_points,0) + coalesce(o.total_points,0),
             wallet_address   = m.wallet,
             updated_at       = now()
        from public.user_profiles o
       where c.fid = m.new_fid and o.fid = m.old_fid;
      update public.user_activities set user_id = (select id from public.user_profiles where fid = m.new_fid)
       where user_id = (select id from public.user_profiles where fid = m.old_fid);
      update public.token_claims set user_id = (select id from public.user_profiles where fid = m.new_fid)
       where user_id = (select id from public.user_profiles where fid = m.old_fid);
      delete from public.user_profiles where fid = m.old_fid;
    else
      update public.user_profiles set fid = m.new_fid, wallet_address = m.wallet, updated_at = now()
       where fid = m.old_fid;
    end if;

    if exists (select 1 from information_schema.columns
                where table_schema='public' and table_name='user_profiles' and column_name='linked_fid') then
      update public.user_profiles set linked_fid = m.new_fid where linked_fid = m.old_fid;
    end if;

    update public.wallet_fid_v2_map set applied_at = now() where old_fid = m.old_fid;
  end loop;
end $$;

-- post-checks: re-running the dry run should show v1_rows_with_wallet_candidates
-- dropping by the number of applied map rows; re-running section 3 is a no-op.
select count(*) filter (where applied_at is not null) as applied, count(*) as mapped from public.wallet_fid_v2_map;

-- commit;   -- or: rollback;
*/
