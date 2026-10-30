-- APPLIED 2026-10-29 via Supabase MCP (59 merged, 109,975 pts; audit in public.profile_merge_audit). Merge duplicate-wallet profiles (dry run 2026-10-29: 59 mergeable groups, 59 profiles merged away, 109,975 pts).
-- Rule: within a lower(wallet_address) group, merge only when at most ONE profile has a real Farcaster fid (fid > 0).
-- Groups with >=2 real fids (25 groups / 54 profiles) are two real people sharing a wallet and are SKIPPED.
-- Survivor = real fid first, then latest activity, then most points. Losers are NOT deleted: stats are added to the
-- survivor, the loser's wallet is cleared and its points are zeroed, and every change is recorded in an audit table for rollback.
begin;

create table if not exists public.profile_merge_audit (
  id bigserial primary key, merged_at timestamptz default now(),
  wallet text not null, survivor_fid int not null, loser_fid int not null, loser_snapshot jsonb not null
);
alter table public.profile_merge_audit enable row level security;
revoke all on public.profile_merge_audit from anon, authenticated;

create temp table _m on commit drop as
with p as (
  select fid, lower(wallet_address) w, coalesce(total_points,0) pts,
         greatest(last_activity,last_seen,updated_at) la
  from public.user_profiles where wallet_address is not null),
g as (select w from p group by w having count(*)>1 and count(*) filter (where fid>0) < 2),
r as (select p.*, row_number() over (partition by p.w order by (p.fid>0) desc, p.la desc nulls last, p.pts desc) rk
      from p join g using (w))
select l.w, s.fid survivor_fid, l.fid loser_fid
from r l join r s on s.w=l.w and s.rk=1 where l.rk>1;

-- safety: never merge a real fid away
do $$ begin if exists (select 1 from _m where loser_fid>0) then raise exception 'real fid in loser set'; end if; end $$;

insert into public.profile_merge_audit (wallet, survivor_fid, loser_fid, loser_snapshot)
select m.w, m.survivor_fid, m.loser_fid, to_jsonb(u) from _m m join public.user_profiles u on u.fid=m.loser_fid;

update public.user_profiles s set
  total_points        = coalesce(s.total_points,0)        + a.total_points,
  available_points    = coalesce(s.available_points,0)    + a.available_points,
  claimed_tokens      = coalesce(s.claimed_tokens,0)      + a.claimed_tokens,
  games_played        = coalesce(s.games_played,0)        + a.games_played,
  total_score         = coalesce(s.total_score,0)         + a.total_score,
  treasures_found     = coalesce(s.treasures_found,0)     + a.treasures_found,
  items_collected     = coalesce(s.items_collected,0)     + a.items_collected,
  time_played_minutes = coalesce(s.time_played_minutes,0) + a.time_played_minutes,
  time_played_seconds = coalesce(s.time_played_seconds,0) + a.time_played_seconds,
  high_score          = greatest(coalesce(s.high_score,0), a.high_score),
  updated_at = now()
from (
  select m.survivor_fid,
    sum(coalesce(u.total_points,0)) total_points, sum(coalesce(u.available_points,0)) available_points,
    sum(coalesce(u.claimed_tokens,0)) claimed_tokens, sum(coalesce(u.games_played,0)) games_played,
    sum(coalesce(u.total_score,0)) total_score, sum(coalesce(u.treasures_found,0)) treasures_found,
    sum(coalesce(u.items_collected,0)) items_collected, sum(coalesce(u.time_played_minutes,0)) time_played_minutes,
    sum(coalesce(u.time_played_seconds,0)) time_played_seconds, max(coalesce(u.high_score,0)) high_score
  from _m m join public.user_profiles u on u.fid=m.loser_fid group by 1) a
where s.fid=a.survivor_fid;

update public.user_profiles u set wallet_address=null, total_points=0, available_points=0, claimed_tokens=0,
  linked_fid=m.survivor_fid, updated_at=now()
from _m m where u.fid=m.loser_fid;

-- Verify before commit: expect 59 audit rows for this run.
select count(*) merged from public.profile_merge_audit where merged_at > now() - interval '1 minute';
commit;

-- Unique index is deferred until the 25 shared-wallet conflict groups are resolved:
-- create unique index concurrently user_profiles_wallet_lower_uniq on public.user_profiles (lower(wallet_address)) where wallet_address is not null;
