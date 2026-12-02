-- NOT APPLIED. Do not run this until an operator has reviewed the dry-run
-- output, generated the map, and is ready to remap wallet-only users off the
-- legacy 2_000_000–2_999_999 band (which real Farcaster FIDs will eventually
-- enter) onto the v2 band 2_000_000_000–2_099_999_999 (still inside int4).
--
-- The app already looks up existing v1 rows and only assigns v2 to *new*
-- wallets, so this migration is optional until you want a single namespace.
-- It does NOT touch user_profiles_backup_20261101, payout amounts, or balances
-- except to move them with the remapped fid.
--
-- Postgres has no keccak256, so the mapping is computed offline:
--
--   STEP 1  run the DRY RUN section (read-only). Export query A as CSV.
--   STEP 2  node scripts/build-wallet-fid-v2-map.mjs < v1.csv > v2_map.sql
--   STEP 3  review queries B/C/D, then run the MERGE section with v2_map.sql
--           pasted where indicated. Everything is one transaction; ROLLBACK
--           instead of COMMIT if anything looks off.
--
-- Expected change (as of the 2026-12-02 audit, numbers will drift):
--   ~4366 user_profiles rows in 2M–3M whose wallet_address is a 0x address
--   and whose fid equals walletToFidLegacy(wallet) would be remapped to
--   walletToFidV2(wallet). Child tables with a `fid` or `linked_fid` /
--   `user_fid` column would be re-keyed the same way. Farcaster users
--   (fid < 2M, or any row whose fid is not the v1 hash of its wallet)
--   are left alone. Rows already in the v2 band are left alone.

-------------------------------------------------------------------------------
-- DRY RUN (read-only)
-------------------------------------------------------------------------------
-- A) candidate v1 wallet-only rows (export as CSV: fid,wallet_address)
select fid, lower(wallet_address) as wallet_address
  from public.user_profiles
 where fid >= 2000000 and fid < 3000000
   and wallet_address ~* '^0x[0-9a-f]{40}$'
 order by fid;

-- B) wallets that appear on more than one profile row
select lower(wallet_address) as wallet, array_agg(fid order by fid) as fids, count(*)
  from public.user_profiles
 where wallet_address is not null
 group by 1 having count(*) > 1
 order by 3 desc;

-- C) every public table with a fid column (these get re-keyed)
select table_name from information_schema.columns
 where table_schema = 'public' and column_name = 'fid' and table_name <> 'user_profiles'
 order by 1;

-- D) other fid-like columns that must also move
select table_name, column_name from information_schema.columns
 where table_schema = 'public' and column_name in ('linked_fid', 'user_fid')
 order by 1, 2;

-- Counts only (sanity)
select
  count(*) filter (where fid >= 2000000 and fid < 3000000) as v1_band,
  count(*) filter (where fid >= 2000000000 and fid < 2100000000) as v2_band,
  count(*) filter (where fid < 2000000) as below_2m
  from public.user_profiles;

-------------------------------------------------------------------------------
-- MERGE (do not run until the map has been reviewed)
-------------------------------------------------------------------------------
/*
begin;

create temp table wallet_fid_v2_map (
  old_fid integer primary key,
  new_fid integer not null,
  wallet text not null
) on commit drop;

-- >>> paste output of scripts/build-wallet-fid-v2-map.mjs here <<<

-- Preview: which v2 targets already exist (should usually be none before first rollout)
select m.*, (p.fid is not null) as v2_exists,
       o.available_points as v1_points,
       p.available_points as v2_points
  from wallet_fid_v2_map m
  join public.user_profiles o on o.fid = m.old_fid
  left join public.user_profiles p on p.fid = m.new_fid;

do $$
declare t record; m record; n bigint;
begin
  for m in select * from wallet_fid_v2_map loop
    if exists (select 1 from public.user_profiles where fid = m.new_fid) then
      update public.user_profiles c
         set available_points = coalesce(c.available_points, 0) + coalesce(o.available_points, 0),
             total_points = coalesce(c.total_points, 0) + coalesce(o.total_points, 0),
             wallet_address = m.wallet,
             wallet_address_verified = coalesce(c.wallet_address_verified, false)
               or coalesce(o.wallet_address_verified, false),
             updated_at = now()
        from public.user_profiles o
       where c.fid = m.new_fid and o.fid = m.old_fid;
    end if;

    for t in
      select table_name from information_schema.columns
       where table_schema = 'public' and column_name = 'fid'
         and table_name not in ('user_profiles')
         and table_name in (select table_name from information_schema.tables
                             where table_schema = 'public' and table_type = 'BASE TABLE')
    loop
      begin
        execute format('update public.%I set fid = $1 where fid = $2', t.table_name)
          using m.new_fid, m.old_fid;
        get diagnostics n = row_count;
        if n > 0 then raise notice '% -> %: % rows in %', m.old_fid, m.new_fid, n, t.table_name; end if;
      exception when unique_violation then
        raise notice 'CONFLICT % -> % in % (left on old fid, merge manually)', m.old_fid, m.new_fid, t.table_name;
      end;
    end loop;

    -- linked_fid / user_fid pointers
    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'user_profiles' and column_name = 'linked_fid'
    ) then
      update public.user_profiles set linked_fid = m.new_fid where linked_fid = m.old_fid;
    end if;

    for t in
      select table_name, column_name from information_schema.columns
       where table_schema = 'public' and column_name = 'user_fid'
         and table_name in (select table_name from information_schema.tables
                             where table_schema = 'public' and table_type = 'BASE TABLE')
    loop
      begin
        execute format('update public.%I set %I = $1 where %I = $2', t.table_name, t.column_name, t.column_name)
          using m.new_fid, m.old_fid;
      exception when unique_violation then
        raise notice 'CONFLICT user_fid % -> % in %', m.old_fid, m.new_fid, t.table_name;
      end;
    end loop;

    if exists (select 1 from public.user_profiles where fid = m.new_fid) then
      update public.user_activities set user_id = (select id from public.user_profiles where fid = m.new_fid)
       where user_id = (select id from public.user_profiles where fid = m.old_fid);
      update public.token_claims set user_id = (select id from public.user_profiles where fid = m.new_fid)
       where user_id = (select id from public.user_profiles where fid = m.old_fid);
      delete from public.user_profiles where fid = m.old_fid;
    else
      update public.user_profiles
         set fid = m.new_fid, wallet_address = m.wallet, updated_at = now()
       where fid = m.old_fid;
    end if;
  end loop;
end $$;

-- Post-check: v1 wallet-hash rows should be gone
select fid, wallet_address from public.user_profiles
 where fid >= 2000000 and fid < 3000000
   and wallet_address ~* '^0x[0-9a-f]{40}$';

-- commit;   -- or: rollback;
*/
