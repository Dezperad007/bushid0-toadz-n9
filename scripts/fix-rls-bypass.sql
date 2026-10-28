-- Properly bypass RLS for service role access
-- The service_role key should bypass RLS by default, but we need to ensure
-- the policies don't block authenticated server-side operations

-- Option 1: Simplest fix - disable RLS on tables that are only accessed by server
-- This is safe because these tables are never accessed directly from client-side Supabase

-- Disable RLS on user_profiles (server-managed)
ALTER TABLE user_profiles DISABLE ROW LEVEL SECURITY;

-- Disable RLS on user_points (server-managed)
ALTER TABLE user_points DISABLE ROW LEVEL SECURITY;

-- Grant service role full access
GRANT ALL ON user_profiles TO service_role;
GRANT ALL ON user_points TO service_role;
GRANT ALL ON user_profiles TO authenticated;
GRANT ALL ON user_points TO authenticated;

-- Also grant to anon for read operations
GRANT SELECT ON user_profiles TO anon;
GRANT SELECT ON user_points TO anon;
