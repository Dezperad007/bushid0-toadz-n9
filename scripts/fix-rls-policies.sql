-- Fix RLS policies to allow Supabase service role to perform necessary operations
-- The service role key (with rls=bypass) should be able to read/write for the app to function

-- Enable RLS on user_profiles if not already enabled
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;

-- Drop existing policies to recreate them
DROP POLICY IF EXISTS "Service role can read user_profiles" ON user_profiles;
DROP POLICY IF EXISTS "Service role can insert user_profiles" ON user_profiles;
DROP POLICY IF EXISTS "Service role can update user_profiles" ON user_profiles;

-- Create policy to allow service role (authenticated) to select from user_profiles
CREATE POLICY "Service role can read user_profiles" ON user_profiles
FOR SELECT
USING (auth.uid() IS NOT NULL OR current_setting('role') = 'service_role');

-- Create policy to allow service role to insert into user_profiles
CREATE POLICY "Service role can insert user_profiles" ON user_profiles
FOR INSERT
WITH CHECK (auth.uid() IS NOT NULL OR current_setting('role') = 'service_role');

-- Create policy to allow service role to update user_profiles
CREATE POLICY "Service role can update user_profiles" ON user_profiles
FOR UPDATE
USING (auth.uid() IS NOT NULL OR current_setting('role') = 'service_role');

-- Enable RLS on user_points if not already enabled
ALTER TABLE user_points ENABLE ROW LEVEL SECURITY;

-- Drop existing policies
DROP POLICY IF EXISTS "Service role can read user_points" ON user_points;
DROP POLICY IF EXISTS "Service role can insert user_points" ON user_points;
DROP POLICY IF EXISTS "Service role can update user_points" ON user_points;

-- Create policy to allow service role to select from user_points
CREATE POLICY "Service role can read user_points" ON user_points
FOR SELECT
USING (auth.uid() IS NOT NULL OR current_setting('role') = 'service_role');

-- Create policy to allow service role to insert into user_points
CREATE POLICY "Service role can insert user_points" ON user_points
FOR INSERT
WITH CHECK (auth.uid() IS NOT NULL OR current_setting('role') = 'service_role');

-- Create policy to allow service role to update user_points
CREATE POLICY "Service role can update user_points" ON user_points
FOR UPDATE
USING (auth.uid() IS NOT NULL OR current_setting('role') = 'service_role');
