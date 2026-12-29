-- Idempotent markers for the Cycle 1 Gi countdown and gate-opens one-off notifications.
alter table public.tournament_cycles
  add column if not exists countdown_notified_at timestamptz,
  add column if not exists countdown1_notified_at timestamptz,
  add column if not exists gate_notified_at timestamptz;
