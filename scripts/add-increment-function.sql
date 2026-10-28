-- Helper function to atomically increment user points
CREATE OR REPLACE FUNCTION increment_user_points(
    p_user_id UUID,
    p_points INTEGER
)
RETURNS VOID AS $$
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
