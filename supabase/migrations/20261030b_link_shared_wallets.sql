-- APPLIED 2026-10-30 18:46 UTC via Supabase MCP (4 merged, 25 links, view 5,749 rows; index applied as a separate non-concurrent migration).
-- Dry run 2026-10-30 (read-only): 25 groups, 4 placeholder merges (14,700 pts), 25 links (55,300 pts stay on the linked fid),
-- 0 other duplicate wallets, 59 existing linked_fid rows (all from 20261030_merge, wallet already cleared).
-- Primary = the group's OLDEST real fid (smallest fid > 0). Undo: 20261030b_link_shared_wallets_undo.sql
begin;

-- ---------- (2a) columns ----------
alter table public.user_profiles
  add column if not exists is_primary boolean not null default true,
  add column if not exists link_kind text,                 -- 'merged' (points moved) | 'shared_wallet' (points kept, display combined)
  add column if not exists points_combined_at timestamptz;  -- set when a shared_wallet link is verified and points move

-- earlier merge losers (linked_fid set, wallet cleared, 0 pts) are not primary either
update public.user_profiles set is_primary=false, link_kind='merged' where linked_fid is not null and link_kind is null;

-- ---------- groups ----------
create temp table _g on commit drop as
with p as (select fid, lower(wallet_address) w from public.user_profiles where wallet_address is not null),
g as (select w from p group by w having count(*) filter (where fid>0) >= 2)
select p.w, min(p.fid) filter (where p.fid>0) over (partition by p.w) primary_fid, p.fid
from p join g using (w);

-- ---------- (1) merge negative-fid placeholders into the primary (same pattern as 20261030_merge) ----------
create temp table _m on commit drop as
select w, primary_fid survivor_fid, fid loser_fid from _g where fid <= 0;

do $$ begin
  if exists (select 1 from _m where loser_fid > 0) then raise exception 'real fid in loser set'; end if;
  if (select count(*) from _m) <> 4 then raise exception 'expected 4 placeholder merges, got %', (select count(*) from _m); end if;
end $$;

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
  linked_fid=m.survivor_fid, is_primary=false, link_kind='merged', updated_at=now()
from _m m where u.fid=m.loser_fid;

-- ---------- (2b) link newer real fids to the primary; nothing deleted or zeroed ----------
update public.user_profiles u set linked_fid=g.primary_fid, is_primary=false, link_kind='shared_wallet', updated_at=now()
from _g g where u.fid=g.fid and g.fid>0 and g.fid<>g.primary_fid;

do $$ begin
  if (select count(*) from public.user_profiles where link_kind='shared_wallet') <> 25 then
    raise exception 'expected 25 shared_wallet links'; end if;
end $$;

-- ---------- leaderboard view: one row per primary, display points combined ----------
create or replace view public.leaderboard_entries with (security_invoker = true) as
select u.*,
  coalesce(u.total_points,0) + coalesce(l.pts,0)                    as display_points,
  greatest(u.last_activity, l.last_activity)                         as display_last_activity,
  coalesce(l.fids, '{}'::int[])                                      as linked_fids
from public.user_profiles u
left join (
  select linked_fid, sum(coalesce(total_points,0)) pts, max(last_activity) last_activity, array_agg(fid order by fid) fids
  from public.user_profiles
  where link_kind='shared_wallet' and points_combined_at is null
  group by linked_fid) l on l.linked_fid=u.fid
where u.is_primary;
revoke all on public.leaderboard_entries from anon, authenticated;

-- ---------- verified combine: move a linked fid's points into its primary (called by the app after ownership proof) ----------
create or replace function public.combine_linked_profile(p_fid int) returns int
language plpgsql security definer set search_path = public as $$
declare v_primary int; v_pts int;
begin
  select linked_fid, coalesce(total_points,0) into v_primary, v_pts from user_profiles
   where fid=p_fid and link_kind='shared_wallet' and points_combined_at is null for update;
  if v_primary is null then raise exception 'fid % is not an uncombined shared_wallet link', p_fid; end if;
  insert into profile_merge_audit (wallet, survivor_fid, loser_fid, loser_snapshot)
    select lower(wallet_address), v_primary, fid, to_jsonb(u) from user_profiles u where fid=p_fid;
  update user_profiles s set
    total_points=coalesce(s.total_points,0)+coalesce(l.total_points,0),
    available_points=coalesce(s.available_points,0)+coalesce(l.available_points,0),
    claimed_tokens=coalesce(s.claimed_tokens,0)+coalesce(l.claimed_tokens,0), updated_at=now()
  from user_profiles l where l.fid=p_fid and s.fid=v_primary;
  update user_profiles set total_points=0, available_points=0, claimed_tokens=0, points_combined_at=now(), updated_at=now()
   where fid=p_fid;
  return v_pts;
end $$;
revoke all on function public.combine_linked_profile(int) from public, anon, authenticated;

select count(*) filter (where link_kind='shared_wallet') links,
       (select count(*) from profile_merge_audit where merged_at > now() - interval '1 minute') merged_now
from public.user_profiles;
commit;

-- ---------- (3) one primary per wallet (run outside the transaction) ----------
create unique index concurrently if not exists user_profiles_primary_wallet_lower_uniq
  on public.user_profiles (lower(wallet_address)) where wallet_address is not null and is_primary;
