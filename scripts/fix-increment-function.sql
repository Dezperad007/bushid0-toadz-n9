-- FIX: The increment_user_points function was using p_user_id UUID but the code
-- calls it with p_fid INTEGER. This script fixes the mismatch.

-- Drop both old function signatures to avoid "cannot change return type" error
DROP FUNCTION IF EXISTS increment_user_points(UUID, INTEGER) CASCADE;
DROP FUNCTION IF EXISTS increment_user_points(INTEGER, INTEGER) CASCADE;

-- Create the correct function that uses FID (integer)
CREATE FUNCTION increment_user_points(
    p_fid INTEGER,
    p_points INTEGER
)
RETURNS VOID AS $$
BEGIN
    -- Update user_profiles
    UPDATE user_profiles
    SET 
        total_points = COALESCE(total_points, 0) + p_points,
        available_points = COALESCE(available_points, 0) + p_points,
        updated_at = NOW()
    WHERE fid = p_fid;
    
    -- Also update user_points table if it exists
    UPDATE user_points
    SET 
        total_points = COALESCE(total_points, 0) + p_points,
        available_points = COALESCE(available_points, 0) + p_points
    WHERE fid = p_fid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permission
GRANT EXECUTE ON FUNCTION increment_user_points(INTEGER, INTEGER) TO authenticated, service_role, anon;

-- Drop old check_and_reset_weekly_points function
DROP FUNCTION IF EXISTS check_and_reset_weekly_points() CASCADE;
DROP FUNCTION IF EXISTS check_and_reset_weekly_points(INTEGER) CASCADE;

-- Create new check_and_reset_weekly_points function that resets unclaimed points
CREATE FUNCTION check_and_reset_weekly_points()
RETURNS TABLE(
  total_users_checked INTEGER,
  total_users_reset INTEGER,
  reset_details JSONB
) AS $$
DECLARE
  v_total_checked INTEGER := 0;
  v_total_reset INTEGER := 0;
  v_reset_details JSONB := '[]'::jsonb;
  v_user RECORD;
BEGIN
  -- Find all users where last reset was more than 7 days ago and they have unclaimed points
  FOR v_user IN 
    SELECT 
      id,
      fid,
      available_points,
      points_last_reset
    FROM user_profiles
    WHERE available_points > 0
      AND (
        points_last_reset IS NULL 
        OR points_last_reset < NOW() - INTERVAL '7 days'
      )
  LOOP
    v_total_checked := v_total_checked + 1;
    
    -- Reset their available_points to 0
    UPDATE user_profiles
    SET 
      available_points = 0,
      points_last_reset = NOW(),
      updated_at = NOW()
    WHERE id = v_user.id;
    
    -- Also reset in user_points table if exists
    UPDATE user_points
    SET 
      available_points = 0,
      points_last_reset = NOW()
    WHERE fid = v_user.fid;
    
    v_total_reset := v_total_reset + 1;
    
    -- Build details JSON
    v_reset_details := v_reset_details || jsonb_build_array(
      jsonb_build_object(
        'fid', v_user.fid,
        'points_forfeited', v_user.available_points,
        'last_reset', v_user.points_last_reset,
        'reset_time', NOW()
      )
    );
  END LOOP;
  
  -- Return results
  total_users_checked := v_total_checked;
  total_users_reset := v_total_reset;
  reset_details := v_reset_details;
  RETURN NEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permission
GRANT EXECUTE ON FUNCTION check_and_reset_weekly_points() TO authenticated, service_role, anon;

-- Create index to optimize the weekly reset query
CREATE INDEX IF NOT EXISTS idx_user_profiles_weekly_reset 
ON user_profiles(points_last_reset, available_points)
WHERE available_points > 0;
