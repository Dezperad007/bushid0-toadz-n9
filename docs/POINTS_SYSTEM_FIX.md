# Points System Fix Summary

## Problems Fixed

### 1. **Points Not Being Saved** ✅
**Root Cause**: The `increment_user_points` SQL function expected `p_user_id UUID` but the code was calling it with `p_fid INTEGER`.

**Fix**: Updated SQL function to accept `p_fid INTEGER` instead of UUID, matching what the code passes.

### 2. **Weekly Reset Not Working** ✅
**Root Cause**: 
- SQL function was using wrong column name (`weekly_points_last_reset` instead of `points_last_reset`)
- Reset logic wasn't being triggered properly

**Fix**: 
- Updated SQL function to use correct column `points_last_reset`
- Improved reset logic to properly check if 7 days have passed and reset to 0

## What Gets Saved Now

When a user earns points:
1. **total_points** - Lifetime sum of all earned points (always increases)
2. **available_points** - Points the user can still claim (decreases when claimed, resets to 0 after 7 days if not claimed)

## Weekly Reset Behavior

The system now properly:
1. Checks if 7 days have passed since `points_last_reset`
2. If unclaimed points exist AND 7+ days have passed:
   - Sets `available_points = 0` (user loses unclaimed points)
   - Updates `points_last_reset = NOW()` (resets the 7-day timer)
3. User keeps their `total_points` (for leaderboard/stats)

## New Logging

### In `lib/database.ts`:
- **addPoints()** - Logs when points are added and verifies they were saved
- **addActivity()** - Logs activity type, points earned, and cooldown updates
- **checkWeeklyReset()** - Logs:
  - Days since last reset
  - Whether reset is needed
  - How many points will be lost
  - When reset occurs

### New Diagnostic Endpoint:
`GET /api/points-diagnostic?fid=XXX`

Returns:
- Global stats (total users, total points distributed)
- User-specific stats (if fid provided):
  - Current points balance
  - Days since last reset
  - Whether user is ready for reset
  - Recent activities
  - SQL function health check

## Testing

1. **Verify Points Are Saved**:
   ```
   GET /api/points-diagnostic?fid=123
   ```
   Check that `totalPoints` and `availablePoints` match database

2. **Test Weekly Reset**:
   - Create test user with points
   - Set `points_last_reset` to 8+ days ago in database
   - Call `checkWeeklyReset()` → should reset available_points to 0

3. **Monitor Logs**:
   - All point changes are now logged with `[v0]` prefix
   - Search logs for specific FIDs to trace their activity

## Database Schema

User points stored in two tables:
- `user_profiles` - Primary table with points data
- `user_points` - Synced copy for compatibility

Both tables have:
- `total_points` - Lifetime earnings
- `available_points` - Claimable points
- `points_last_reset` - Last reset timestamp
