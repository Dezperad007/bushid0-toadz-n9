-- Claim fee replay protection.
--
-- The claim route used to SELECT token_claims by fee_tx_hash and proceed if no
-- row existed. Two concurrent requests with the same hash both passed that check
-- before either inserted, so one paid fee could trigger two distributions.
--
-- claim_fee_reservations makes the fee hash a primary key. The route INSERTs a
-- reservation before it moves any tokens; the second concurrent request hits a
-- unique violation and is rejected. If distribution fails the reservation is
-- deleted so the user can retry with the same fee.

create table if not exists public.claim_fee_reservations (
  fee_tx_hash text primary key,
  fid integer not null,
  recipient_address text not null,
  -- reserved  = row inserted, distribution not yet broadcast (released on failure)
  -- broadcast = distribution tx sent; hash stays burned even if the tx is slow
  -- completed = claim recorded in token_claims
  status text not null default 'reserved' check (status in ('pending', 'reserved', 'broadcast', 'completed')),
  distribution_tx_hash text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.claim_fee_reservations enable row level security;
alter table public.claim_fee_reservations force row level security;

-- Server-only table: no client policies. The service role bypasses RLS.

-- Belt and braces: also make historical token_claims unique on fee_tx_hash so
-- the audit table itself can never hold two claims for one fee.
-- Seven historical double-submits already exist, so the uniqueness guarantee
-- is scoped to rows created from now on; the reservations table above is the
-- primary guard and covers all claims regardless of age.
create unique index if not exists token_claims_fee_tx_hash_unique
  on public.token_claims (fee_tx_hash)
  where fee_tx_hash is not null and created_at >= '2026-10-23';
