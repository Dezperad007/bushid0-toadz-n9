-- DB lockdown. APPLIED 2026-10-29 via Supabase MCP.
-- The app talks to Postgres only through the service_role key (which bypasses
-- RLS), so anon/authenticated need no direct access to anything in public.
-- Run inside a transaction; check the output of the verification queries at the end.

begin;

-- 1) RLS on the core tables (no permissive policies = deny for anon/authenticated).
alter table if exists public.user_profiles        enable row level security;
alter table if exists public.user_points          enable row level security;
alter table if exists public.agent_subscriptions  enable row level security;

-- 2) Drop legacy "Server can ..." / "Service role can ..." policies. These were
--    written as USING (true) for role public, i.e. open to anon. service_role
--    bypasses RLS and never needed them.
do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and (policyname like 'Server can %' or policyname like 'Service role can %')
  loop
    raise notice 'dropping policy % on %.%', r.policyname, r.schemaname, r.tablename;
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- 3) No direct table/sequence access for client roles.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- 4) Server-only functions: every overload, whatever its signature.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('increment_user_points', 'consume_siwe_nonce',
                         'check_and_reset_weekly_points', 'cleanup_expired_signatures',
                         'get_time_until_weekly_reset')
  loop
    raise notice 'locking down %', r.sig;
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
    execute format('alter function %s set search_path = public', r.sig);
  end loop;
end $$;

-- 5) Pin search_path on remaining public functions (advisor 0011).
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proconfig is null
  loop
    execute format('alter function %s set search_path = public', r.sig);
  end loop;
end $$;

-- Verification (should show rls=true, no client grants, no matching policies):
select relname, relrowsecurity as rls
  from pg_class
 where relnamespace = 'public'::regnamespace
   and relname in ('user_profiles', 'user_points', 'agent_subscriptions');

select table_name, grantee, privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public' and grantee in ('anon', 'authenticated');

select p.oid::regprocedure, p.proconfig, p.proacl
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('increment_user_points', 'consume_siwe_nonce',
                     'check_and_reset_weekly_points', 'cleanup_expired_signatures');

commit;
