-- Standard Web Push (PWA / browser) subscriptions for the daily 9 AM ET notification.
-- Server-only: RLS on with NO policies, and no grants to anon/authenticated, so only
-- the service role (API routes + daily cron) can read or write rows.
create table if not exists public.web_push_subscriptions (
  id bigint generated always as identity primary key,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  fid bigint null,
  wallet text null,
  platform text null,
  user_agent text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz null,
  failure_count integer not null default 0,
  constraint web_push_endpoint_https check (endpoint like 'https://%' and length(endpoint) <= 1024),
  constraint web_push_keys_len check (length(p256dh) between 80 and 100 and length(auth) between 16 and 32)
);

alter table public.web_push_subscriptions enable row level security;
revoke all on table public.web_push_subscriptions from anon, authenticated;
