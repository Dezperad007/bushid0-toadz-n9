-- Record which site origin created each Web Push subscription.
-- Safe to re-run. Does not delete or rewrite existing rows (legacy origin stays null).
alter table if exists public.web_push_subscriptions add column if not exists origin text;
