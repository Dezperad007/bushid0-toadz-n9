-- Tournament Cycles (Cycle 1 of 7). Idempotent: safe to re-run.
-- Owner: edit starts_at / ends_at / pot_* on public.tournament_cycles after applying.
-- App degrades to a built-in Cycle 1 config until this script is applied.
-- Do not run against production from CI; apply from the Supabase SQL editor.

begin;

create table if not exists public.tournament_cycles (
  id bigint generated always as identity primary key,
  cycle_number integer not null,
  season_year integer not null,
  title text not null,
  status text not null default 'upcoming',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  pot_label text not null default 'TBD',
  pot_amount numeric,
  pot_token text,
  payout_split integer[] not null default '{50,30,20}',
  start_notified_at timestamptz,
  end_notified_at timestamptz,
  last_reminder_notified_at timestamptz,
  countdown_notified_at timestamptz,
  countdown1_notified_at timestamptz,
  gate_notified_at timestamptz,
  countdown_telegram_at timestamptz,
  countdown1_telegram_at timestamptz,
  gate_telegram_at timestamptz,
  start_telegram_at timestamptz,
  reminder_telegram_at timestamptz,
  end_telegram_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tournament_cycles
  add column if not exists pot_label text not null default 'TBD',
  add column if not exists pot_amount numeric,
  add column if not exists pot_token text,
  add column if not exists payout_split integer[] not null default '{50,30,20}',
  add column if not exists start_notified_at timestamptz,
  add column if not exists end_notified_at timestamptz,
  add column if not exists last_reminder_notified_at timestamptz,
  add column if not exists countdown_notified_at timestamptz,
  add column if not exists countdown1_notified_at timestamptz,
  add column if not exists gate_notified_at timestamptz,
  add column if not exists countdown_telegram_at timestamptz,
  add column if not exists countdown1_telegram_at timestamptz,
  add column if not exists gate_telegram_at timestamptz,
  add column if not exists start_telegram_at timestamptz,
  add column if not exists reminder_telegram_at timestamptz,
  add column if not exists end_telegram_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycles_cycle_number_check'
      and conrelid = 'public.tournament_cycles'::regclass
  ) then
    alter table public.tournament_cycles
      add constraint tournament_cycles_cycle_number_check
      check (cycle_number between 1 and 7);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycles_status_check'
      and conrelid = 'public.tournament_cycles'::regclass
  ) then
    alter table public.tournament_cycles
      add constraint tournament_cycles_status_check
      check (status in ('upcoming', 'active', 'ended', 'finalized'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycles_window_check'
      and conrelid = 'public.tournament_cycles'::regclass
  ) then
    alter table public.tournament_cycles
      add constraint tournament_cycles_window_check
      check (ends_at > starts_at);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycles_season_cycle_unique'
      and conrelid = 'public.tournament_cycles'::regclass
  ) then
    alter table public.tournament_cycles
      add constraint tournament_cycles_season_cycle_unique
      unique (season_year, cycle_number);
  end if;
end $$;

create index if not exists tournament_cycles_status_starts_idx
  on public.tournament_cycles (status, starts_at);
create index if not exists tournament_cycles_window_idx
  on public.tournament_cycles (starts_at, ends_at);

create table if not exists public.tournament_cycle_payouts (
  id bigint generated always as identity primary key,
  cycle_id bigint not null references public.tournament_cycles (id) on delete cascade,
  rank integer not null,
  fid integer not null,
  wallet_address text,
  cycle_points integer not null default 0,
  share_pct integer not null,
  payout_amount numeric,
  display_name text,
  pot_token text,
  tx_hash text,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycle_payouts_rank_check'
      and conrelid = 'public.tournament_cycle_payouts'::regclass
  ) then
    alter table public.tournament_cycle_payouts
      add constraint tournament_cycle_payouts_rank_check
      check (rank between 1 and 3);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycle_payouts_share_check'
      and conrelid = 'public.tournament_cycle_payouts'::regclass
  ) then
    alter table public.tournament_cycle_payouts
      add constraint tournament_cycle_payouts_share_check
      check (share_pct in (50, 30, 20));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycle_payouts_status_check'
      and conrelid = 'public.tournament_cycle_payouts'::regclass
  ) then
    alter table public.tournament_cycle_payouts
      add constraint tournament_cycle_payouts_status_check
      check (status in ('pending', 'ready', 'sent', 'failed', 'skipped'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'tournament_cycle_payouts_cycle_rank_unique'
      and conrelid = 'public.tournament_cycle_payouts'::regclass
  ) then
    alter table public.tournament_cycle_payouts
      add constraint tournament_cycle_payouts_cycle_rank_unique
      unique (cycle_id, rank);
  end if;
end $$;

alter table public.tournament_cycle_payouts
  add column if not exists display_name text,
  add column if not exists pot_token text;

create index if not exists tournament_cycle_payouts_cycle_id_idx
  on public.tournament_cycle_payouts (cycle_id);
create index if not exists tournament_cycle_payouts_fid_idx
  on public.tournament_cycle_payouts (fid);

-- Window scans for cycle standings (created_at / claimed_at already indexed on some envs).
create index if not exists user_activities_created_at_fid_idx
  on public.user_activities (created_at, fid);
create index if not exists token_claims_claimed_at_fid_idx
  on public.token_claims (claimed_at, fid);

alter table public.tournament_cycles enable row level security;
alter table public.tournament_cycle_payouts enable row level security;
revoke all on table public.tournament_cycles from public, anon, authenticated;
revoke all on table public.tournament_cycle_payouts from public, anon, authenticated;
grant all on table public.tournament_cycles to service_role;
grant all on table public.tournament_cycle_payouts to service_role;
grant usage, select on sequence public.tournament_cycles_id_seq to service_role;
grant usage, select on sequence public.tournament_cycle_payouts_id_seq to service_role;

-- 2027 season: 7 cycles × 49 days, 3-day gap. Cycle 1 starts 2027-01-01 00:00 UTC.
-- Owner can UPDATE these timestamps and pot fields before go-live.
insert into public.tournament_cycles (
  cycle_number, season_year, title, status, starts_at, ends_at, pot_label, payout_split
) values
  (1, 2027, 'Cycle 1 Gi', 'upcoming', '2027-01-01T00:00:00.000Z', '2027-02-19T00:00:00.000Z', 'TBD', '{50,30,20}'),
  (2, 2027, 'Cycle 2 Yu', 'upcoming', '2027-02-22T00:00:00.000Z', '2027-04-12T00:00:00.000Z', 'TBD', '{50,30,20}'),
  (3, 2027, 'Cycle 3 Jin', 'upcoming', '2027-04-15T00:00:00.000Z', '2027-06-03T00:00:00.000Z', 'TBD', '{50,30,20}'),
  (4, 2027, 'Cycle 4 Rei', 'upcoming', '2027-06-06T00:00:00.000Z', '2027-07-25T00:00:00.000Z', 'TBD', '{50,30,20}'),
  (5, 2027, 'Cycle 5 Makoto', 'upcoming', '2027-07-28T00:00:00.000Z', '2027-09-15T00:00:00.000Z', 'TBD', '{50,30,20}'),
  (6, 2027, 'Cycle 6 Meiyo', 'upcoming', '2027-09-18T00:00:00.000Z', '2027-11-06T00:00:00.000Z', 'TBD', '{50,30,20}'),
  (7, 2027, 'Cycle 7 Chugi', 'upcoming', '2027-11-09T00:00:00.000Z', '2027-12-28T00:00:00.000Z', 'TBD', '{50,30,20}')
on conflict (season_year, cycle_number) do nothing;

-- Keep Bushidō titles current if an earlier seed used generic Cycle N names.
update public.tournament_cycles set title = 'Cycle 1 Gi', updated_at = now()
  where season_year = 2027 and cycle_number = 1 and title in ('Cycle 1', 'Cycle 1 Gi');
update public.tournament_cycles set title = 'Cycle 2 Yu', updated_at = now()
  where season_year = 2027 and cycle_number = 2 and title in ('Cycle 2', 'Cycle 2 Yu');
update public.tournament_cycles set title = 'Cycle 3 Jin', updated_at = now()
  where season_year = 2027 and cycle_number = 3 and title in ('Cycle 3', 'Cycle 3 Jin');
update public.tournament_cycles set title = 'Cycle 4 Rei', updated_at = now()
  where season_year = 2027 and cycle_number = 4 and title in ('Cycle 4', 'Cycle 4 Rei');
update public.tournament_cycles set title = 'Cycle 5 Makoto', updated_at = now()
  where season_year = 2027 and cycle_number = 5 and title in ('Cycle 5', 'Cycle 5 Makoto');
update public.tournament_cycles set title = 'Cycle 6 Meiyo', updated_at = now()
  where season_year = 2027 and cycle_number = 6 and title in ('Cycle 6', 'Cycle 6 Meiyo');
update public.tournament_cycles set title = 'Cycle 7 Chugi', updated_at = now()
  where season_year = 2027 and cycle_number = 7 and title in ('Cycle 7', 'Cycle 7 Chugi');

commit;
