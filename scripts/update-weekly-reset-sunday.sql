-- Drop and recreate check_and_reset_weekly_points with new signature
DROP FUNCTION IF EXISTS public.check_and_reset_weekly_points(integer) CASCADE;

-- Update check_and_reset_weekly_points to reset at Sunday 12:00 AM UTC instead of rolling 7 days
CREATE FUNCTION public.check_and_reset_weekly_points(p_fid integer)
 RETURNS TABLE(was_reset boolean, previous_points integer, reset_at timestamp with time zone, days_until_reset numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_last_reset TIMESTAMPTZ;
  v_available_points INTEGER;
  v_next_sunday TIMESTAMPTZ;
  v_current_time TIMESTAMPTZ;
BEGIN
  v_current_time := now() AT TIME ZONE 'UTC';
  
  -- Calculate next Sunday at 12:00 AM UTC
  -- If today is Sunday before noon, next Sunday is today
  -- Otherwise, next Sunday is 7 days minus days_since_last_sunday
  v_next_sunday := (v_current_time::date + INTERVAL '1 day' * (7 - EXTRACT(DOW FROM v_current_time)::int))::timestamp with time zone AT TIME ZONE 'UTC';
  IF v_next_sunday <= v_current_time THEN
    v_next_sunday := v_next_sunday + INTERVAL '7 days';
  END IF;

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
    days_until_reset := EXTRACT(DAY FROM (v_next_sunday - v_current_time));
    RETURN NEXT;
    RETURN;
  END IF;

  -- Check if last_reset is before the most recent Sunday midnight
  -- This handles the case where a reset already happened this week
  IF v_last_reset IS NULL OR v_last_reset < (v_next_sunday - INTERVAL '7 days') THEN
    -- Reset available points to 0 and update the reset timestamp to now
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
      'reset_reason', 'Sunday midnight reset',
      'reset_at', now()::text,
      'next_reset', v_next_sunday::text
    ));

    was_reset := TRUE;
    previous_points := v_available_points;
    reset_at := now();
    days_until_reset := 7;
    RETURN NEXT;
    RETURN;
  ELSE
    was_reset := FALSE;
    previous_points := v_available_points;
    reset_at := v_last_reset;
    days_until_reset := EXTRACT(DAY FROM (v_next_sunday - v_current_time));
    RETURN NEXT;
    RETURN;
  END IF;
END;
$function$;

-- Add a helper function to calculate time until next Sunday midnight
CREATE OR REPLACE FUNCTION public.get_time_until_weekly_reset()
 RETURNS TABLE(days integer, hours integer, minutes integer, seconds integer, total_seconds bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_current_time TIMESTAMPTZ;
  v_next_sunday TIMESTAMPTZ;
  v_time_diff INTERVAL;
BEGIN
  v_current_time := now() AT TIME ZONE 'UTC';
  
  -- Calculate next Sunday at 12:00 AM UTC
  v_next_sunday := (v_current_time::date + INTERVAL '1 day' * (7 - EXTRACT(DOW FROM v_current_time)::int))::timestamp with time zone AT TIME ZONE 'UTC';
  IF v_next_sunday <= v_current_time THEN
    v_next_sunday := v_next_sunday + INTERVAL '7 days';
  END IF;

  v_time_diff := v_next_sunday - v_current_time;
  
  days := EXTRACT(DAY FROM v_time_diff)::integer;
  hours := EXTRACT(HOUR FROM v_time_diff)::integer;
  minutes := EXTRACT(MINUTE FROM v_time_diff)::integer;
  seconds := EXTRACT(SECOND FROM v_time_diff)::integer;
  total_seconds := EXTRACT(EPOCH FROM v_time_diff)::bigint;
  
  RETURN NEXT;
END;
$function$;
