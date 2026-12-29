-- Cycle board only. Shares count 0.5x; reveals stay 0.25x; Super Toby stays 5x.
-- Safe to re-run. Does not change All-Time totals or claimable points.

begin;

create or replace function public.cycle_activity_weight(p_activity_type text)
returns numeric
language sql
immutable
as $$
  select case
    when p_activity_type in ('weekly_reset', 'game_session', 'wallet_auth') then 0
    when p_activity_type = 'game_score' then 5
    when p_activity_type in ('app_share', 'claim_share') then 0.5
    when p_activity_type = 'market_refresh' then 0.25
    else 1
  end
$$;

revoke all on function public.cycle_activity_weight(text) from public, anon, authenticated;
grant execute on function public.cycle_activity_weight(text) to service_role;

commit;
