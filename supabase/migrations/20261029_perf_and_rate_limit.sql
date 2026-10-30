-- APPLIED 2026-10-29 via Supabase MCP.
-- 1) Duplicate index (identical to idx_user_profiles_total_points).
drop index if exists public.idx_user_profiles_points;

-- 2) RLS initplan: evaluate auth.jwt() once per statement, not per row.
alter policy "Users can read their own token claims" on public.token_claims
  using (fid = coalesce(((select auth.jwt()) ->> 'fid')::integer, -1));
alter policy "Users can read their own activities" on public.user_activities
  using (fid = coalesce(((select auth.jwt()) ->> 'fid')::integer, -1));
alter policy "Users can read their own claim shares" on public.claim_shares
  using (fid = coalesce(((select auth.jwt()) ->> 'fid')::bigint, -1::bigint));
alter policy "Users can read their own profile" on public.user_profiles
  using (fid = coalesce(((select auth.jwt()) ->> 'fid')::integer, -1));
alter policy "Users can read their own points" on public.user_points
  using (fid = coalesce(((select auth.jwt()) ->> 'fid')::integer, -1));

-- 3) Shared fixed-window rate limiter (service_role only).
create table if not exists public.rate_limits (
  key        text primary key,
  count      integer     not null,
  reset_at   timestamptz not null
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;
grant all on public.rate_limits to service_role;
create index if not exists idx_rate_limits_reset_at on public.rate_limits (reset_at);

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_ms integer)
returns table (allowed boolean, hits integer, reset_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_now timestamptz := now();
begin
  insert into public.rate_limits as r (key, count, reset_at)
       values (p_key, 1, v_now + make_interval(secs => p_window_ms / 1000.0))
  on conflict (key) do update
     set count    = case when r.reset_at <= v_now then 1 else r.count + 1 end,
         reset_at = case when r.reset_at <= v_now then v_now + make_interval(secs => p_window_ms / 1000.0) else r.reset_at end
  returning r.count <= p_limit, r.count, r.reset_at into allowed, hits, reset_at;
  -- opportunistic cleanup (~1% of calls)
  if random() < 0.01 then delete from public.rate_limits where rate_limits.reset_at < v_now - interval '1 hour'; end if;
  return next;
end $$;
revoke execute on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
