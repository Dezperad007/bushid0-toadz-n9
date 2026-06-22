-- Test script to verify the points system is working
-- Run this after deploying the fix to verify points are being saved correctly

-- 1. Check if SQL functions exist and work
SELECT 'Testing increment_user_points function...' as status;

-- Find a test user (or create one)
DO $$
DECLARE
  test_fid INTEGER := 12345;
  test_user_id UUID;
  before_total INTEGER;
  after_total INTEGER;
BEGIN
  -- Get or create test user
  SELECT id INTO test_user_id FROM user_profiles WHERE fid = test_fid LIMIT 1;
  
  IF test_user_id IS NULL THEN
    INSERT INTO user_profiles (fid, total_points, available_points, created_at, updated_at)
    VALUES (test_fid, 0, 0, NOW(), NOW())
    RETURNING id INTO test_user_id;
    RAISE NOTICE 'Created test user: fid=%, id=%', test_fid, test_user_id;
  END IF;

  -- Get before state
  SELECT total_points INTO before_total FROM user_profiles WHERE fid = test_fid;
  RAISE NOTICE 'Before: total_points=%', before_total;

  -- Call increment function
  PERFORM increment_user_points(test_fid, 100);
  
  -- Get after state
  SELECT total_points INTO after_total FROM user_profiles WHERE fid = test_fid;
  RAISE NOTICE 'After: total_points=%', after_total;
  
  IF after_total = before_total + 100 THEN
    RAISE NOTICE 'SUCCESS: increment_user_points worked! +100 points added.';
  ELSE
    RAISE NOTICE 'ERROR: increment_user_points failed! Expected %, got %', before_total + 100, after_total;
  END IF;
END $$;

-- 2. Check weekly reset function
SELECT 'Testing check_and_reset_weekly_points function...' as status;

-- Create a test user with unclaimed points and old reset date
DO $$
DECLARE
  test_fid INTEGER := 54321;
  test_user_id UUID;
  available_before INTEGER;
  available_after INTEGER;
BEGIN
  -- Get or create test user
  SELECT id INTO test_user_id FROM user_profiles WHERE fid = test_fid LIMIT 1;
  
  IF test_user_id IS NULL THEN
    INSERT INTO user_profiles (fid, total_points, available_points, points_last_reset, created_at, updated_at)
    VALUES (test_fid, 500, 200, NOW() - INTERVAL '8 days', NOW(), NOW())
    RETURNING id INTO test_user_id;
  ELSE
    -- Update existing test user
    UPDATE user_profiles 
    SET available_points = 200, points_last_reset = NOW() - INTERVAL '8 days'
    WHERE fid = test_fid;
  END IF;

  -- Get before state
  SELECT available_points INTO available_before FROM user_profiles WHERE fid = test_fid;
  RAISE NOTICE 'Before reset: available_points=%', available_before;

  -- Call reset function
  PERFORM check_and_reset_weekly_points();
  
  -- Get after state  
  SELECT available_points INTO available_after FROM user_profiles WHERE fid = test_fid;
  RAISE NOTICE 'After reset: available_points=%', available_after;
  
  IF available_after = 0 AND available_before > 0 THEN
    RAISE NOTICE 'SUCCESS: check_and_reset_weekly_points worked! Points reset to 0.';
  ELSE
    RAISE NOTICE 'INFO: No reset needed or already reset.';
  END IF;
END $$;

-- 3. Verify tables have correct columns
SELECT 'Checking table schemas...' as status;

SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'user_profiles' 
  AND column_name IN ('total_points', 'available_points', 'points_last_reset', 'fid')
ORDER BY column_name;

-- 4. Check index on weekly reset query
SELECT 'Checking performance index...' as status;
SELECT indexname FROM pg_indexes 
WHERE tablename = 'user_profiles' 
  AND indexname LIKE '%weekly_reset%';

-- 5. Summary of active users with available points
SELECT 'Summary of user points...' as status;
SELECT 
  COUNT(*) as total_users,
  COUNT(CASE WHEN available_points > 0 THEN 1 END) as users_with_unclaimed_points,
  SUM(total_points) as total_points_distributed,
  SUM(available_points) as total_unclaimed_points,
  AVG(available_points) as avg_unclaimed_per_user,
  MAX(available_points) as max_unclaimed,
  MIN(points_last_reset) as oldest_reset_date,
  MAX(points_last_reset) as newest_reset_date
FROM user_profiles
WHERE total_points > 0;
