-- Fix update_user_streak function to handle NULL last_activity and edge cases
CREATE OR REPLACE FUNCTION update_user_streak(user_id UUID)
RETURNS VOID AS $$
DECLARE
    last_activity_date DATE;
    current_streak INTEGER;
    last_login DATE;
BEGIN
    -- Get user's last activity date and current streak
    SELECT DATE(last_activity), streak_days, DATE(last_login_claim)
    INTO last_activity_date, current_streak, last_login
    FROM user_profiles 
    WHERE id = user_id;
    
    -- Handle NULL last_activity (brand new user)
    IF last_activity_date IS NULL THEN
        UPDATE user_profiles 
        SET streak_days = 1,
            last_activity = NOW(),
            updated_at = NOW()
        WHERE id = user_id;
        RETURN;
    END IF;

    -- If last activity was today, just update the timestamp (don't double-count)
    IF last_activity_date = CURRENT_DATE THEN
        UPDATE user_profiles 
        SET last_activity = NOW(),
            updated_at = NOW()
        WHERE id = user_id;
    -- If last activity was yesterday, increment streak
    ELSIF last_activity_date = CURRENT_DATE - INTERVAL '1 day' THEN
        UPDATE user_profiles 
        SET streak_days = COALESCE(current_streak, 0) + 1,
            last_activity = NOW(),
            updated_at = NOW()
        WHERE id = user_id;
    -- If last activity was more than 1 day ago, reset streak to 1
    ELSE
        UPDATE user_profiles 
        SET streak_days = 1,
            last_activity = NOW(),
            updated_at = NOW()
        WHERE id = user_id;
    END IF;
END;
$$ LANGUAGE plpgsql;
