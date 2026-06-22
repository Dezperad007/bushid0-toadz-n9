-- Verify all functions were created
SELECT 
    p.proname AS function_name,
    pg_get_function_arguments(p.oid) AS arguments,
    pg_get_function_result(p.oid) AS return_type
FROM pg_proc p
JOIN pg_namespace n ON p.pronamespace = n.oid
WHERE n.nspname = 'public'
AND p.proname IN (
    'update_updated_at_column',
    'increment_user_points',
    'get_global_stats',
    'get_user_cooldown_status'
)
ORDER BY p.proname;

-- Verify tables exist
SELECT 
    table_name,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_name = t.table_name) as column_count
FROM information_schema.tables t
WHERE table_schema = 'public'
AND table_name IN ('user_profiles', 'user_activities', 'token_claims')
ORDER BY table_name;

-- Test get_global_stats function
SELECT * FROM get_global_stats();

-- Test cooldown function with a test FID (will return all true for non-existent user)
SELECT * FROM get_user_cooldown_status(999999);

-- Show sample of existing users (if any)
SELECT 
    fid,
    username,
    total_points,
    available_points,
    claimed_tokens,
    streak_days,
    created_at
FROM user_profiles
ORDER BY total_points DESC
LIMIT 10;
