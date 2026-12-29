-- Cycle 1 Gi one-off notification markers and the exact-time gate-opens job.
-- Apply from the Supabase SQL editor after merge. Do not run from CI.
-- Store the bearer secret in Vault first (SQL editor), never in this file:
--   select vault.create_secret('<CYCLE_TRIGGER_SECRET>', 'cycle_trigger_secret');

begin;

alter table public.tournament_cycles
  add column if not exists countdown_notified_at timestamptz,
  add column if not exists countdown1_notified_at timestamptz,
  add column if not exists gate_notified_at timestamptz;

commit;

-- One-shot gate-opens send at Cycle 1 Gi start: 2027-01-01 00:00 UTC.
-- Requires pg_cron and pg_net. The job reads cycle_trigger_secret from Vault,
-- POSTs the gate event, then unschedules itself.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id from cron.job where jobname = 'cycle-1-gi-gate-opens';
  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;
end $$;

select cron.schedule(
  'cycle-1-gi-gate-opens',
  '0 0 1 1 *',
  $cron$
  select net.http_post(
    url := 'https://bushidotoadz.world/api/notifications/cycle/trigger',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'cycle_trigger_secret'
        limit 1
      )
    ),
    body := jsonb_build_object('event', 'gate', 'cycle', 1)
  );
  select cron.unschedule('cycle-1-gi-gate-opens');
  $cron$
);
