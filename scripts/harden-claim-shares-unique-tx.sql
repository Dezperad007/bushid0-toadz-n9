-- Harden public.claim_shares so each claim_tx_hash can earn share points at most once
-- (defense-in-depth alongside /api/share-claim verification).
-- Scoped to rows created from 2027-01-01 UTC onward so historical Dec 29 dummy hashes
-- do not block index creation.

create unique index if not exists claim_shares_claim_tx_hash_uniq
  on public.claim_shares (lower(claim_tx_hash))
  where claim_tx_hash is not null and created_at >= '2027-01-01 00:00:00+00'::timestamptz;

create or replace function public.award_share_points(p_fid integer, p_points integer, p_claim_tx_hash text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_new integer;
  v_norm_hash text;
  v_claim_exists boolean;
begin
  v_norm_hash := lower(trim(coalesce(p_claim_tx_hash, '')));
  if v_norm_hash !~ '^0x[0-9a-f]{64}$' then
    return null;
  end if;

  select exists (
    select 1
      from public.token_claims tc
     where tc.fid = p_fid
       and (lower(tc.transaction_hash) = v_norm_hash or lower(tc.distribution_tx_hash) = v_norm_hash)
  ) into v_claim_exists;

  if not v_claim_exists then
    return null;
  end if;

  begin
    insert into public.claim_shares (fid, claim_tx_hash, points_awarded)
    values (p_fid, v_norm_hash, p_points);
  exception when unique_violation then
    return null;
  end;

  update public.user_profiles
     set available_points = coalesce(available_points, 0) + p_points,
         updated_at = now()
   where fid = p_fid
  returning available_points into v_new;

  if v_new is null then
    raise exception 'user_profiles row not found for fid %', p_fid;
  end if;
  return v_new;
end;
$function$;
