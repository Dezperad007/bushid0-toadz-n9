-- Add a column to track when points were last reset (so we know the 7-day window start)
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS points_last_reset timestamp with time zone DEFAULT now();

-- Also add to user_points table for consistency
ALTER TABLE user_points ADD COLUMN IF NOT EXISTS points_last_reset timestamp with time zone DEFAULT now();

-- Set existing users' reset timestamp to now (gives them a fresh 7-day window from today)
UPDATE user_profiles SET points_last_reset = now() WHERE points_last_reset IS NULL;
UPDATE user_points SET points_last_reset = now() WHERE points_last_reset IS NULL;

-- Create a function that checks and resets points if 7 days have passed
-- This is called every time we fetch a user's points
CREATE OR REPLACE FUNCTION check_and_reset_weekly_points(p_fid INTEGER)
RETURNS TABLE(
  was_reset BOOLEAN,
  previous_points INTEGER,
  reset_at TIMESTAMPTZ
) AS $$
DECLARE
  v_last_reset TIMESTAMPTZ;
  v_available_points INTEGER;
BEGIN
  -- Get the user's last reset time and current points
  SELECT up.points_last_reset, up.available_points
  INTO v_last_reset, v_available_points
  FROM user_profiles up
  WHERE up.fid = p_fid;

  -- If no user found, return no reset
  IF NOT FOUND THEN
    was_reset := FALSE;
    previous_points := 0;
    reset_at := now();
    RETURN NEXT;
    RETURN;
  END IF;

  -- Check if 7 days have passed since last reset
  IF v_last_reset IS NULL OR (now() - v_last_reset) >= INTERVAL '7 days' THEN
    -- Reset available points to 0 and update the reset timestamp
    UPDATE user_profiles
    SET available_points = 0,
        points_last_reset = now(),
        last_activity = now()
    WHERE fid = p_fid;

    -- Also reset in user_points table if it exists
    UPDATE user_points
    SET available_points = 0,
        points_last_reset = now()
    WHERE fid = p_fid;

    -- Log the reset in user_activities
    INSERT INTO user_activities (fid, activity_type, points_earned, metadata)
    VALUES (p_fid, 'weekly_reset', 0, jsonb_build_object(
      'previous_points', v_available_points,
      'reset_reason', '7-day expiry',
      'reset_at', now()::text
    ));

    was_reset := TRUE;
    previous_points := v_available_points;
    reset_at := now();
    RETURN NEXT;
    RETURN;
  ELSE
    was_reset := FALSE;
    previous_points := v_available_points;
    reset_at := v_last_reset;
    RETURN NEXT;
    RETURN;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
