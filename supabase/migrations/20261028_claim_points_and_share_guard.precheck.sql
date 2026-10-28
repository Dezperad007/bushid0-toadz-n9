-- READ-ONLY pre-check for 20261028_claim_points_and_share_guard.sql.
-- Its unique indexes fail to build if duplicates already exist. Both queries
-- must return zero rows before applying that migration.

-- claim_shares_fid_daily_uniq: (fid, UTC date)
select fid,
       (created_at at time zone 'UTC')::date as utc_day,
       count(*)                              as n,
       array_agg(created_at order by created_at) as created_ats
  from public.claim_shares
 group by 1, 2
having count(*) > 1
 order by n desc, utc_day desc;

-- auth_signatures_nonce_uniq: (nonce)
select nonce,
       count(*)                                         as n,
       array_agg(distinct wallet_address)               as wallets,
       min(created_at) as first_seen, max(created_at)   as last_seen
  from public.auth_signatures
 group by nonce
having count(*) > 1
 order by n desc;
