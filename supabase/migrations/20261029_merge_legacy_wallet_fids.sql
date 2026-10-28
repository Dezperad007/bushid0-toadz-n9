-- ONE-OFF: re-key legacy wallet-only accounts that were created with random
-- FIDs >= 3,000,000 (old route algorithms) onto the canonical pseudo-FID
-- (lib/wallet-fid.ts: keccak256(lower(address))[0:4] % 1e6 + 2,000,000).
-- NOT APPLIED. Postgres has no keccak256, so the mapping is computed offline:
--
--   STEP 1  run the DRY RUN section below (read-only), export query A as CSV
--   STEP 2  node scripts/build-legacy-fid-map.mjs < legacy.csv > legacy_map.sql
--   STEP 3  review queries B/C, then run the MERGE section with legacy_map.sql
--           pasted where indicated. Everything runs in one transaction; check
--           the notices and ROLLBACK instead of COMMIT if anything looks off.

-------------------------------------------------------------------------------
-- DRY RUN (read-only)
-------------------------------------------------------------------------------
-- A) candidate legacy rows (export as CSV: fid,wallet_address)
select fid, lower(wallet_address) as wallet_address
  from public.user_profiles
 where fid >= 3000000
   and wallet_address ~* '^0x[0-9a-f]{40}$'
   and coalesce(auth_method, 'wallet') = 'wallet'
 order by fid;

-- B) wallets that appear on more than one profile row (expected after the bug)
select lower(wallet_address) as wallet, array_agg(fid order by fid) as fids, count(*)
  from public.user_profiles
 where wallet_address is not null
 group by 1 having count(*) > 1
 order by 3 desc;

-- C) every public table with a fid column (these get re-keyed)
select table_name from information_schema.columns
 where table_schema = 'public' and column_name = 'fid' and table_name <> 'user_profiles'
 order by 1;

-------------------------------------------------------------------------------
-- MERGE
-------------------------------------------------------------------------------
/*
begin;

create temp table legacy_fid_map (old_fid integer primary key, new_fid integer not null, wallet text not null)
  on commit drop;

-- >>> paste output of scripts/build-legacy-fid-map.mjs here <<<

-- Preview: which targets already have a canonical row (points are summed into it)
select m.*, (p.fid is not null) as canonical_exists, o.available_points as legacy_points, p.available_points as canonical_points
  from legacy_fid_map m
  join public.user_profiles o on o.fid = m.old_fid
  left join public.user_profiles p on p.fid = m.new_fid;

do $$
declare t record; m record; n bigint;
begin
  for m in select * from legacy_fid_map loop
    if exists (select 1 from public.user_profiles where fid = m.new_fid) then
      -- Canonical row exists: carry the legacy balance over, then retire the legacy row.
      update public.user_profiles c
         set available_points = coalesce(c.available_points, 0) + coalesce(o.available_points, 0),
             wallet_address = m.wallet,
             wallet_address_verified = coalesce(c.wallet_address_verified, false) or coalesce(o.wallet_address_verified, false),
             updated_at = now()
        from public.user_profiles o
       where c.fid = m.new_fid and o.fid = m.old_fid;
    end if;

    -- Re-key child tables. Rows that would violate a unique constraint on the
    -- canonical fid are left on the old fid and reported (resolve by hand).
    for t in
      select table_name from information_schema.columns
       where table_schema = 'public' and column_name = 'fid'
         and table_name not in ('user_profiles')
         and table_name in (select table_name from information_schema.tables
                             where table_schema = 'public' and table_type = 'BASE TABLE')
    loop
      begin
        execute format('update public.%I set fid = $1 where fid = $2', t.table_name) using m.new_fid, m.old_fid;
        get diagnostics n = row_count;
        if n > 0 then raise notice '% -> %: % rows in %', m.old_fid, m.new_fid, n, t.table_name; end if;
      exception when unique_violation then
        raise notice 'CONFLICT % -> % in % (left on old fid, merge manually)', m.old_fid, m.new_fid, t.table_name;
      end;
    end loop;

    if exists (select 1 from public.user_profiles where fid = m.new_fid) then
      -- user_id FKs (user_activities, token_claims) point at the legacy row's id.
      update public.user_activities set user_id = (select id from public.user_profiles where fid = m.new_fid)
       where user_id = (select id from public.user_profiles where fid = m.old_fid);
      update public.token_claims set user_id = (select id from public.user_profiles where fid = m.new_fid)
       where user_id = (select id from public.user_profiles where fid = m.old_fid);
      delete from public.user_profiles where fid = m.old_fid;
    else
      update public.user_profiles set fid = m.new_fid, wallet_address = m.wallet, updated_at = now()
       where fid = m.old_fid;
    end if;
  end loop;
end $$;

-- Post-check: should return zero rows
select fid, wallet_address from public.user_profiles
 where fid >= 3000000 and wallet_address ~* '^0x[0-9a-f]{40}$' and coalesce(auth_method, 'wallet') = 'wallet';

-- commit;   -- or: rollback;
*/
