-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create user_profiles table
CREATE TABLE IF NOT EXISTS user_profiles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    fid INTEGER UNIQUE NOT NULL,
    username TEXT,
    display_name TEXT,
    wallet_address TEXT,
    total_points INTEGER DEFAULT 0,
    available_points INTEGER DEFAULT 0,
    claimed_tokens INTEGER DEFAULT 0,
    streak_days INTEGER DEFAULT 0,
    last_activity TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    referral_code TEXT UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create user_activities table
CREATE TABLE IF NOT EXISTS user_activities (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES user_profiles(id) ON DELETE CASCADE,
    activity_type TEXT NOT NULL,
    points_earned INTEGER DEFAULT 0,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create token_claims table
CREATE TABLE IF NOT EXISTS token_claims (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES user_profiles(id) ON DELETE CASCADE,
    tokens_claimed INTEGER NOT NULL,
    points_used INTEGER NOT NULL,
    transaction_hash TEXT,
    recipient_address TEXT NOT NULL,
    is_live BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_user_profiles_fid ON user_profiles(fid);
CREATE INDEX IF NOT EXISTS idx_user_profiles_total_points ON user_profiles(total_points DESC);
CREATE INDEX IF NOT EXISTS idx_user_profiles_wallet_address ON user_profiles(wallet_address);
CREATE INDEX IF NOT EXISTS idx_user_profiles_referral_code ON user_profiles(referral_code);

CREATE INDEX IF NOT EXISTS idx_user_activities_user_id ON user_activities(user_id);
CREATE INDEX IF NOT EXISTS idx_user_activities_activity_type ON user_activities(activity_type);
CREATE INDEX IF NOT EXISTS idx_user_activities_created_at ON user_activities(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_token_claims_user_id ON token_claims(user_id);
CREATE INDEX IF NOT EXISTS idx_token_claims_created_at ON token_claims(created_at DESC);

-- Create RPC function for cooldown status
CREATE OR REPLACE FUNCTION get_user_cooldown_status(user_id UUID)
RETURNS JSON AS $$
DECLARE
    last_reveal TIMESTAMP WITH TIME ZONE;
    last_share TIMESTAMP WITH TIME ZONE;
    last_game TIMESTAMP WITH TIME ZONE;
    reveal_hours_left INTEGER;
    share_hours_left INTEGER;
    game_hours_left INTEGER;
    result JSON;
BEGIN
    -- Get last activity timestamps
    SELECT MAX(created_at) INTO last_reveal
    FROM user_activities 
    WHERE user_activities.user_id = get_user_cooldown_status.user_id 
    AND activity_type = 'market_refresh';
    
    SELECT MAX(created_at) INTO last_share
    FROM user_activities 
    WHERE user_activities.user_id = get_user_cooldown_status.user_id 
    AND activity_type = 'app_share';
    
    SELECT MAX(created_at) INTO last_game
    FROM user_activities 
    WHERE user_activities.user_id = get_user_cooldown_status.user_id 
    AND activity_type = 'game_play';
    
    -- Calculate hours left (24 hour cooldown)
    reveal_hours_left := CASE 
        WHEN last_reveal IS NULL THEN 0
        ELSE GREATEST(0, 24 - EXTRACT(EPOCH FROM (NOW() - last_reveal))/3600)::INTEGER
    END;
    
    share_hours_left := CASE 
        WHEN last_share IS NULL THEN 0
        ELSE GREATEST(0, 24 - EXTRACT(EPOCH FROM (NOW() - last_share))/3600)::INTEGER
    END;
    
    game_hours_left := CASE 
        WHEN last_game IS NULL THEN 0
        ELSE GREATEST(0, 24 - EXTRACT(EPOCH FROM (NOW() - last_game))/3600)::INTEGER
    END;
    
    -- Build result JSON
    result := json_build_object(
        'canClaimReveal', reveal_hours_left = 0,
        'canClaimShare', share_hours_left = 0,
        'canClaimGame', game_hours_left = 0,
        'revealHoursLeft', reveal_hours_left,
        'shareHoursLeft', share_hours_left,
        'gameHoursLeft', game_hours_left,
        'lastReveal', last_reveal,
        'lastShare', last_share,
        'lastGame', last_game
    );
    
    RETURN result;
END;
$$ LANGUAGE plpgsql;

-- Create RPC function for global stats
CREATE OR REPLACE FUNCTION get_global_stats()
RETURNS JSON AS $$
DECLARE
    total_users INTEGER;
    total_points BIGINT;
    total_tokens_claimed BIGINT;
    total_activities INTEGER;
    result JSON;
BEGIN
    SELECT COUNT(*) INTO total_users FROM user_profiles;
    SELECT COALESCE(SUM(total_points), 0) INTO total_points FROM user_profiles;
    SELECT COALESCE(SUM(claimed_tokens), 0) INTO total_tokens_claimed FROM user_profiles;
    SELECT COUNT(*) INTO total_activities FROM user_activities;
    
    result := json_build_object(
        'totalUsers', total_users,
        'totalPoints', total_points,
        'totalTokensClaimed', total_tokens_claimed,
        'totalActivities', total_activities
    );
    
    RETURN result;
END;
$$ LANGUAGE plpgsql;

-- Create RPC function for updating user streaks
CREATE OR REPLACE FUNCTION update_user_streak(user_id UUID)
RETURNS VOID AS $$
DECLARE
    last_activity_date DATE;
    current_streak INTEGER;
BEGIN
    -- Get user's last activity date and current streak
    SELECT DATE(last_activity), streak_days 
    INTO last_activity_date, current_streak
    FROM user_profiles 
    WHERE id = user_id;
    
    -- If last activity was yesterday, increment streak
    -- If last activity was today, do nothing
    -- If last activity was before yesterday, reset streak to 1
    IF last_activity_date = CURRENT_DATE - INTERVAL '1 day' THEN
        -- Increment streak
        UPDATE user_profiles 
        SET streak_days = current_streak + 1,
            last_activity = NOW(),
            updated_at = NOW()
        WHERE id = user_id;
    ELSIF last_activity_date < CURRENT_DATE - INTERVAL '1 day' THEN
        -- Reset streak
        UPDATE user_profiles 
        SET streak_days = 1,
            last_activity = NOW(),
            updated_at = NOW()
        WHERE id = user_id;
    ELSE
        -- Just update last activity time
        UPDATE user_profiles 
        SET last_activity = NOW(),
            updated_at = NOW()
        WHERE id = user_id;
    END IF;
END;
$$ LANGUAGE plpgsql;

-- Create RPC function for leaderboard with rank
CREATE OR REPLACE FUNCTION get_leaderboard_with_rank(limit_count INTEGER DEFAULT 100)
RETURNS TABLE (
    id UUID,
    fid INTEGER,
    username TEXT,
    display_name TEXT,
    total_points INTEGER,
    claimed_tokens INTEGER,
    streak_days INTEGER,
    rank BIGINT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        up.id,
        up.fid,
        up.username,
        up.display_name,
        up.total_points,
        up.claimed_tokens,
        up.streak_days,
        ROW_NUMBER() OVER (ORDER BY up.total_points DESC) as rank
    FROM user_profiles up
    ORDER BY up.total_points DESC
    LIMIT limit_count;
END;
$$ LANGUAGE plpgsql;

-- Create updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create triggers for updated_at
DROP TRIGGER IF EXISTS update_user_profiles_updated_at ON user_profiles;
CREATE TRIGGER update_user_profiles_updated_at
    BEFORE UPDATE ON user_profiles
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Insert some sample data for testing (optional)
-- INSERT INTO user_profiles (fid, username, display_name, total_points, available_points) 
-- VALUES 
--     (1, 'toadmaster', 'Toad Master', 1000, 500),
--     (2, 'bushidotoad', 'Bushido Toad', 750, 250),
--     (3, 'cryptotoad', 'Crypto Toad', 500, 100)
-- ON CONFLICT (fid) DO NOTHING;

-- Grant necessary permissions (adjust as needed for your setup)
-- GRANT ALL ON user_profiles TO authenticated;
-- GRANT ALL ON user_activities TO authenticated;
-- GRANT ALL ON token_claims TO authenticated;
-- GRANT EXECUTE ON FUNCTION get_user_cooldown_status TO authenticated;
-- GRANT EXECUTE ON FUNCTION get_global_stats TO authenticated;
-- GRANT EXECUTE ON FUNCTION update_user_streak TO authenticated;
-- GRANT EXECUTE ON FUNCTION get_leaderboard_with_rank TO authenticated;

-- Create Row Level Security policies (optional, adjust as needed)
-- ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE user_activities ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE token_claims ENABLE ROW LEVEL SECURITY;

-- Example RLS policies (uncomment and adjust as needed)
-- CREATE POLICY "Users can view their own profile" ON user_profiles
--     FOR SELECT USING (auth.uid()::text = id::text);

-- CREATE POLICY "Users can update their own profile" ON user_profiles
--     FOR UPDATE USING (auth.uid()::text = id::text);
