-- Undo for 20261030b_link_shared_wallets.sql. Run ONLY if needed, ideally before any combine_linked_profile() call.
drop index concurrently if exists public.user_profiles_primary_wallet_lower_uniq;
begin;
-- (a) reverse any verified combines (audit rows written by combine_linked_profile)
update public.user_profiles s set
  total_points = s.total_points - (a.loser_snapshot->>'total_points')::int,
  available_points = s.available_points - coalesce((a.loser_snapshot->>'available_points')::int,0),
  claimed_tokens = s.claimed_tokens - coalesce((a.loser_snapshot->>'claimed_tokens')::int,0)
from public.profile_merge_audit a join public.user_profiles l on l.fid=a.loser_fid
where s.fid=a.survivor_fid and l.link_kind='shared_wallet' and l.points_combined_at is not null
  and a.merged_at >= l.points_combined_at - interval '1 second';
update public.user_profiles l set total_points=(a.loser_snapshot->>'total_points')::int,
  available_points=(a.loser_snapshot->>'available_points')::int,
  claimed_tokens=(a.loser_snapshot->>'claimed_tokens')::int
from public.profile_merge_audit a
where a.loser_fid=l.fid and l.link_kind='shared_wallet' and l.points_combined_at is not null
  and a.merged_at >= l.points_combined_at - interval '1 second';
delete from public.profile_merge_audit a using public.user_profiles l
where a.loser_fid=l.fid and l.link_kind='shared_wallet' and l.points_combined_at is not null;

-- (b) unlink shared-wallet fids
update public.user_profiles set linked_fid=null, is_primary=true, link_kind=null, points_combined_at=null
where link_kind='shared_wallet';

-- (c) restore the 4 placeholder merges from their snapshots (negative loser fids written by 20261030b)
update public.user_profiles s set
  total_points = s.total_points - coalesce((a.loser_snapshot->>'total_points')::int,0),
  available_points = s.available_points - coalesce((a.loser_snapshot->>'available_points')::int,0),
  claimed_tokens = s.claimed_tokens - coalesce((a.loser_snapshot->>'claimed_tokens')::int,0),
  games_played = s.games_played - coalesce((a.loser_snapshot->>'games_played')::int,0),
  total_score = s.total_score - coalesce((a.loser_snapshot->>'total_score')::int,0),
  treasures_found = s.treasures_found - coalesce((a.loser_snapshot->>'treasures_found')::int,0),
  items_collected = s.items_collected - coalesce((a.loser_snapshot->>'items_collected')::int,0),
  time_played_minutes = s.time_played_minutes - coalesce((a.loser_snapshot->>'time_played_minutes')::int,0),
  time_played_seconds = s.time_played_seconds - coalesce((a.loser_snapshot->>'time_played_seconds')::int,0)
  -- high_score is a max(); left as-is (cannot be split)
from public.profile_merge_audit a where a.survivor_fid=s.fid and a.loser_fid<=0
  and a.merged_at >= timestamptz '2026-10-30 18:46:00+00';
update public.user_profiles u set
  wallet_address=a.loser_snapshot->>'wallet_address',
  total_points=(a.loser_snapshot->>'total_points')::int,
  available_points=(a.loser_snapshot->>'available_points')::int,
  claimed_tokens=(a.loser_snapshot->>'claimed_tokens')::int,
  linked_fid=null, is_primary=true, link_kind=null
from public.profile_merge_audit a where a.loser_fid=u.fid and a.loser_fid<=0 and a.merged_at >= timestamptz '2026-10-30 18:46:00+00';
delete from public.profile_merge_audit where loser_fid<=0 and merged_at >= timestamptz '2026-10-30 18:46:00+00';

-- (d) drop added objects (earlier 20261030 merge losers keep their linked_fid)
drop function if exists public.combine_linked_profile(int);
drop view if exists public.leaderboard_entries;
alter table public.user_profiles drop column if exists points_combined_at, drop column if exists link_kind, drop column if exists is_primary;
commit;
