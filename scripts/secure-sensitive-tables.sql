-- Secure sensitive tables with Row Level Security (RLS)
-- This prevents the public API from exposing sensitive data

-- ============================================
-- 1. NOTIFICATION_TOKENS TABLE
-- Contains sensitive push notification tokens
-- Should ONLY be accessible by service_role (server-side)
-- ============================================

-- Enable RLS (this denies all access by default)
ALTER TABLE "public"."notification_tokens" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owner (extra security)
ALTER TABLE "public"."notification_tokens" FORCE ROW LEVEL SECURITY;

-- Revoke all public permissions
REVOKE ALL ON TABLE "public"."notification_tokens" FROM PUBLIC;
REVOKE ALL ON TABLE "public"."notification_tokens" FROM anon;
REVOKE ALL ON TABLE "public"."notification_tokens" FROM authenticated;

-- No policies needed - service_role bypasses RLS automatically
-- This means: clients get NO access, server (service_role) gets full access

-- ============================================
-- 2. CLAIM_SHARES TABLE  
-- Contains claim transaction data
-- Should ONLY be accessible by service_role (server-side)
-- ============================================

-- Enable RLS
ALTER TABLE "public"."claim_shares" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owner
ALTER TABLE "public"."claim_shares" FORCE ROW LEVEL SECURITY;

-- Revoke all public permissions
REVOKE ALL ON TABLE "public"."claim_shares" FROM PUBLIC;
REVOKE ALL ON TABLE "public"."claim_shares" FROM anon;
REVOKE ALL ON TABLE "public"."claim_shares" FROM authenticated;

-- ============================================
-- 3. TOKEN_CLAIMS TABLE (already has RLS enabled, add policies)
-- Contains claim history - users should only see their own claims
-- ============================================

-- Ensure RLS is enabled (it already is, but be safe)
ALTER TABLE "public"."token_claims" ENABLE ROW LEVEL SECURITY;

-- ============================================
-- 4. USER_POINTS TABLE (already has RLS enabled)
-- Users should only access their own points
-- ============================================

-- Ensure RLS is enabled
ALTER TABLE "public"."user_points" ENABLE ROW LEVEL SECURITY;

-- ============================================
-- 5. USER_PROFILES TABLE (already has RLS enabled)
-- Public read for leaderboard, write only for own profile
-- ============================================

-- Ensure RLS is enabled
ALTER TABLE "public"."user_profiles" ENABLE ROW LEVEL SECURITY;

-- ============================================
-- 6. USER_ACTIVITIES TABLE (already has RLS enabled)
-- Users should only see their own activities
-- ============================================

-- Ensure RLS is enabled
ALTER TABLE "public"."user_activities" ENABLE ROW LEVEL SECURITY;

-- ============================================
-- 7. USER_LEADERBOARD TABLE (already has RLS enabled)
-- Public read for leaderboard display
-- ============================================

-- Ensure RLS is enabled  
ALTER TABLE "public"."user_leaderboard" ENABLE ROW LEVEL SECURITY;

-- Done! The notification_tokens and claim_shares tables are now
-- completely inaccessible via the public API (anon/authenticated roles).
-- Your server code using SUPABASE_SERVICE_ROLE_KEY will still have full access.
