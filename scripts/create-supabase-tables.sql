-- Enable UUID extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Drop existing tables if they exist (be careful with this in production!)
-- DROP TABLE IF EXISTS token_claims CASCADE;
-- DROP TABLE IF EXISTS user_activities CASCADE;
-- DROP TABLE IF EXISTS user_profiles CASCADE;

-- User Profiles Table
CREATE TABLE IF NOT EXISTS user_profiles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    fid INTEGER UNIQUE NOT NULL,
    username TEXT,
    display_name TEXT,
    wallet_address TEXT,
    total_points INTEGER DEFAULT 0 NOT NULL,
    available_points INTEGER DEFAULT 0 NOT NULL,
    claimed_tokens INTEGER DEFAULT 0 NOT NULL,
    streak_days INTEGER DEFAULT 0 NOT NULL,
    last_activity TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    pfp_url TEXT,
    base_name TEXT,
    ens_name TEXT
);

-- User Activities Table
CREATE TABLE IF NOT EXISTS user_activities (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
    activity_type TEXT NOT NULL,
    points_earned INTEGER NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Token Claims Table
CREATE TABLE IF NOT EXISTS token_claims (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
    tokens_claimed INTEGER NOT NULL,
    points_used INTEGER NOT NULL,
    transaction_hash TEXT,
    recipient_address TEXT NOT NULL,
    is_live BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for better performance
CREATE INDEX IF NOT EXISTS idx_user_profiles_fid ON user_profiles(fid);
CREATE INDEX IF NOT EXISTS idx_user_profiles_wallet ON user_profiles(wallet_address);
CREATE INDEX IF NOT EXISTS idx_user_profiles_points ON user_profiles(total_points DESC);
CREATE INDEX IF NOT EXISTS idx_user_activities_user_id ON user_activities(user_id);
CREATE INDEX IF NOT EXISTS idx_user_activities_type ON user_activities(activity_type);
CREATE INDEX IF NOT EXISTS idx_user_activities_created_at ON user_activities(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_token_claims_user_id ON token_claims(user_id);
CREATE INDEX IF NOT EXISTS idx_token_claims_created_at ON token_claims(created_at DESC);

-- Function to automatically update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to auto-update updated_at on user_profiles
DROP TRIGGER IF EXISTS update_user_profiles_updated_at ON user_profiles;
CREATE TRIGGER update_user_profiles_updated_at
    BEFORE UPDATE ON user_profiles
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Function to increment user points atomically
CREATE OR REPLACE FUNCTION increment_user_points(
    p_user_id UUID,
    p_points INTEGER
)
RETURNS void AS $$
BEGIN
    UPDATE user_profiles
    SET 
        total_points = total_points + p_points,
        available_points = available_points + p_points,
        last_activity = NOW(),
        updated_at = NOW()
    WHERE id = p_user_id;
END;
$$ LANGUAGE plpgsql;

-- Function to get global stats
CREATE OR REPLACE FUNCTION get_global_stats()
RETURNS TABLE (
    total_users BIGINT,
    total_points BIGINT,
    total_tokens_claimed BIGINT,
    total_activities BIGINT
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        COUNT(DISTINCT up.id)::BIGINT as total_users,
        COALESCE(SUM(up.total_points), 0)::BIGINT as total_points,
        COALESCE(SUM(up.claimed_tokens), 0)::BIGINT as total_tokens_claimed,
        COUNT(ua.id)::BIGINT as total_activities
    FROM user_profiles up
    LEFT JOIN user_activities ua ON up.id = ua.user_id;
END;
$$ LANGUAGE plpgsql;

-- Function to get cooldown status for a user
CREATE OR REPLACE FUNCTION get_user_cooldown_status(user_id UUID)
RETURNS TABLE (
    can_claim_reveal BOOLEAN,
    can_claim_share BOOLEAN,
    can_claim_game BOOLEAN,
    reveal_hours_left INTEGER,
    share_hours_left INTEGER,
    game_hours_left INTEGER,
    last_reveal TIMESTAMP WITH TIME ZONE,
    last_share TIMESTAMP WITH TIME ZONE,
    last_game TIMESTAMP WITH TIME ZONE
) AS $$
DECLARE
    last_reveal_time TIMESTAMP WITH TIME ZONE;
    last_share_time TIMESTAMP WITH TIME ZONE;
    last_game_time TIMESTAMP WITH TIME ZONE;
    now_time TIMESTAMP WITH TIME ZONE := NOW();
BEGIN
    -- Get last activity times for each type
    SELECT MAX(created_at) INTO last_reveal_time
    FROM user_activities
    WHERE user_activities.user_id = get_user_cooldown_status.user_id
    AND activity_type = 'market_refresh';
    
    SELECT MAX(created_at) INTO last_share_time
    FROM user_activities
    WHERE user_activities.user_id = get_user_cooldown_status.user_id
    AND activity_type = 'app_share';
    
    SELECT MAX(created_at) INTO last_game_time
    FROM user_activities
    WHERE user_activities.user_id = get_user_cooldown_status.user_id
    AND activity_type = 'game_play';
    
    -- Calculate cooldown status (7 hours for reveal, 24 hours for share, 4 hours for game)
    RETURN QUERY SELECT
        (last_reveal_time IS NULL OR now_time - last_reveal_time > INTERVAL '7 hours') as can_claim_reveal,
        (last_share_time IS NULL OR now_time - last_share_time > INTERVAL '24 hours') as can_claim_share,
        (last_game_time IS NULL OR now_time - last_game_time > INTERVAL '4 hours') as can_claim_game,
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
        last_reveal_time as last_reveal,
        last_share_time as last_share,
        last_game_time as last_game;
END;
$$ LANGUAGE plpgsql;

-- Insert a test user (optional - remove if not needed)
INSERT INTO user_profiles (fid, username, display_name, total_points, available_points)
VALUES (901823, 'testuser', 'Test User', 0, 0)
ON CONFLICT (fid) DO NOTHING;

-- Grant permissions (uncomment and adjust as needed for your setup)
-- GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
-- GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated;
-- GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- Verify tables were created
SELECT 
    'user_profiles' as table_name, 
    COUNT(*) as row_count 
FROM user_profiles
UNION ALL
SELECT 
    'user_activities' as table_name, 
    COUNT(*) as row_count 
FROM user_activities
UNION ALL
SELECT 
    'token_claims' as table_name, 
    COUNT(*) as row_count 
FROM token_claims;
