-- NOT APPLIED. Review, then run with the service role / SQL editor.

-- 1) Atomic per-FID point reservation for claims.
--    Deducts exactly p_points only if the user still has them; returns the amount
--    deducted (p_points) or 0 if a concurrent claim already took them.
create or replace function public.claim_points(p_fid integer, p_points integer)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_taken integer;
begin
  if p_points is null or p_points < 1 then return 0; end if;
  perform 1 from public.user_profiles where fid = p_fid for update;
  update public.user_profiles
     set available_points = available_points - p_points,
         updated_at = now()
   where fid = p_fid and available_points >= p_points
  returning p_points into v_taken;
  return coalesce(v_taken, 0);
end;
$$;

-- Gives back points reserved by claim_points when the payout did not happen.
create or replace function public.restore_claim_points(p_fid integer, p_points integer)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_points is null or p_points < 1 then return; end if;
  update public.user_profiles
     set available_points = available_points + p_points,
         updated_at = now()
   where fid = p_fid;
end;
$$;

-- 2) One share reward per FID per UTC day, enforced by the database.
--    (Fails if duplicates already exist; dedupe first if so.)
create unique index if not exists claim_shares_fid_daily_uniq
  on public.claim_shares (fid, ((created_at at time zone 'UTC')::date));

-- Inserts the share row and credits points in one transaction.
-- Returns the new available_points, or null if already shared today.
create or replace function public.award_share_points(p_fid integer, p_points integer, p_claim_tx_hash text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_new integer;
begin
  begin
    insert into public.claim_shares (fid, claim_tx_hash, points_awarded)
    values (p_fid, p_claim_tx_hash, p_points);
  exception when unique_violation then
    return null;
  end;
  update public.user_profiles
     set available_points = coalesce(available_points, 0) + p_points,
         updated_at = now()
   where fid = p_fid
  returning available_points into v_new;
  if v_new is null then
    raise exception 'user_profiles row not found for fid %', p_fid;  -- rolls back the share row
  end if;
  return v_new;
end;
$$;

-- 3) Atomic SIWE replay guard: a nonce can be stored only once.
create unique index if not exists auth_signatures_nonce_uniq on public.auth_signatures (nonce);

-- Server-only functions.
revoke execute on function public.claim_points(integer, integer),
  public.restore_claim_points(integer, integer),
  public.award_share_points(integer, integer, text) from public, anon, authenticated;
grant execute on function public.claim_points(integer, integer),
  public.restore_claim_points(integer, integer),
  public.award_share_points(integer, integer, text) to service_role;
