-- PR #48 wiring. Idempotent. Apply from the Supabase SQL editor after merge.
-- Adds Telegram stamps, ended status, and payout display fields.
-- Does not send funds.

begin;

alter table public.tournament_cycles
  add column if not exists countdown_telegram_at timestamptz,
  add column if not exists countdown1_telegram_at timestamptz,
  add column if not exists gate_telegram_at timestamptz,
  add column if not exists start_telegram_at timestamptz,
  add column if not exists reminder_telegram_at timestamptz,
  add column if not exists end_telegram_at timestamptz;

alter table public.tournament_cycles drop constraint if exists tournament_cycles_status_check;
alter table public.tournament_cycles
  add constraint tournament_cycles_status_check
  check (status in ('upcoming', 'active', 'ended', 'finalized'));

alter table public.tournament_cycle_payouts
  add column if not exists display_name text,
  add column if not exists pot_token text;

-- Cycle leaderboard weights. All-Time totals and claimable points do not use this.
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
