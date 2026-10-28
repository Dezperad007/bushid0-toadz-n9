-- Reset all users' total_points, available_points, and claimed_tokens to 0
-- Keeps all user profiles, streaks, and leaderboard entries intact

-- Reset points in user_profiles
UPDATE user_profiles
SET 
  total_points = 0,
  available_points = 0,
  claimed_tokens = 0,
  points_last_reset = NOW();

-- Also reset in user_points if that table exists
UPDATE user_points
SET 
  total_points = 0,
  available_points = 0,
  claimed_tokens = 0;

-- Verify the reset
SELECT fid, username, total_points, available_points, claimed_tokens, streak_days
FROM user_profiles
ORDER BY fid
LIMIT 20;
