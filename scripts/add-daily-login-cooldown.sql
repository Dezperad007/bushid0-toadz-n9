-- Add daily_login cooldown to the get_user_cooldown_status function
-- This prevents users from spamming points by exiting and re-entering the app

-- Drop existing function to recreate with new signature
DROP FUNCTION IF EXISTS get_user_cooldown_status(UUID);
DROP FUNCTION IF EXISTS get_user_cooldown_status(INTEGER);

-- Recreate with FID parameter and daily_login support
CREATE OR REPLACE FUNCTION get_user_cooldown_status(user_fid INTEGER)
RETURNS TABLE (
    can_claim_reveal BOOLEAN,
    can_claim_share BOOLEAN,
    can_claim_game BOOLEAN,
    can_claim_login BOOLEAN,
    reveal_hours_left INTEGER,
    share_hours_left INTEGER,
    game_hours_left INTEGER,
    login_hours_left INTEGER,
    last_reveal TIMESTAMP WITH TIME ZONE,
    last_share TIMESTAMP WITH TIME ZONE,
    last_game TIMESTAMP WITH TIME ZONE,
    last_login TIMESTAMP WITH TIME ZONE
) AS $$
DECLARE
    last_reveal_time TIMESTAMP WITH TIME ZONE;
    last_share_time TIMESTAMP WITH TIME ZONE;
    last_game_time TIMESTAMP WITH TIME ZONE;
    last_login_time TIMESTAMP WITH TIME ZONE;
    now_time TIMESTAMP WITH TIME ZONE := NOW();
BEGIN
    -- Get last activity times for each type
    SELECT MAX(created_at) INTO last_reveal_time
    FROM user_activities
    WHERE user_activities.fid = user_fid
    AND activity_type = 'market_refresh';
    
    SELECT MAX(created_at) INTO last_share_time
    FROM user_activities
    WHERE user_activities.fid = user_fid
    AND activity_type = 'app_share';
    
    SELECT MAX(created_at) INTO last_game_time
    FROM user_activities
    WHERE user_activities.fid = user_fid
    AND activity_type = 'game_play';

    SELECT MAX(created_at) INTO last_login_time
    FROM user_activities
    WHERE user_activities.fid = user_fid
    AND activity_type = 'daily_login';
    
    -- Calculate cooldown status
    -- 7 hours for reveal, 24 hours for share, 4 hours for game, 24 hours for daily_login
    RETURN QUERY SELECT
        (last_reveal_time IS NULL OR now_time - last_reveal_time > INTERVAL '7 hours') as can_claim_reveal,
        (last_share_time IS NULL OR now_time - last_share_time > INTERVAL '24 hours') as can_claim_share,
        (last_game_time IS NULL OR now_time - last_game_time > INTERVAL '4 hours') as can_claim_game,
        (last_login_time IS NULL OR now_time - last_login_time > INTERVAL '24 hours') as can_claim_login,
        CASE 
            WHEN last_reveal_time IS NULL THEN 0
            WHEN now_time - last_reveal_time > INTERVAL '7 hours' THEN 0
            ELSE CEIL(EXTRACT(EPOCH FROM (last_reveal_time + INTERVAL '7 hours' - now_time)) / 3600)::INTEGER
        END as reveal_hours_left,
        CASE 
            WHEN last_share_time IS NULL THEN 0
            WHEN now_time - last_share_time > INTERVAL '24 hours' THEN 0
            ELSE CEIL(EXTRACT(EPOCH FROM (last_share_time + INTERVAL '24 hours' - now_time)) / 3600)::INTEGER
        END as share_hours_left,
        CASE 
            WHEN last_game_time IS NULL THEN 0
            WHEN now_time - last_game_time > INTERVAL '4 hours' THEN 0
            ELSE CEIL(EXTRACT(EPOCH FROM (last_game_time + INTERVAL '4 hours' - now_time)) / 3600)::INTEGER
        END as game_hours_left,
        CASE 
            WHEN last_login_time IS NULL THEN 0
            WHEN now_time - last_login_time > INTERVAL '24 hours' THEN 0
            ELSE CEIL(EXTRACT(EPOCH FROM (last_login_time + INTERVAL '24 hours' - now_time)) / 3600)::INTEGER
        END as login_hours_left,
        last_reveal_time as last_reveal,
        last_share_time as last_share,
        last_game_time as last_game,
        last_login_time as last_login;
END;
$$ LANGUAGE plpgsql;
