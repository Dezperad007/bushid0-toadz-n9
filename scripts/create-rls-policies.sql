-- ============================================================
-- RLS Policies for Bushido Toad Tracker
-- Tables use 'fid' (Farcaster ID) for user identification
-- Server uses service_role key for all writes
-- ============================================================

-- ============================================================
-- user_points - Users read their own, server writes all
-- ============================================================
CREATE POLICY "Users can read their own points"
  ON user_points FOR SELECT
  USING (fid = COALESCE((auth.jwt() ->> 'fid')::integer, -1));

CREATE POLICY "Server can write user_points"
  ON user_points FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Server can update user_points"
  ON user_points FOR UPDATE
  USING (true);

CREATE POLICY "Server can delete user_points"
  ON user_points FOR DELETE
  USING (true);

-- ============================================================
-- user_profiles - Users read their own, server writes all
-- ============================================================
CREATE POLICY "Users can read their own profile"
  ON user_profiles FOR SELECT
  USING (fid = COALESCE((auth.jwt() ->> 'fid')::integer, -1));

CREATE POLICY "Server can write user_profiles"
  ON user_profiles FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Server can update user_profiles"
  ON user_profiles FOR UPDATE
  USING (true);

CREATE POLICY "Server can delete user_profiles"
  ON user_profiles FOR DELETE
  USING (true);

-- ============================================================
-- user_leaderboard - Public readable, server writes
-- ============================================================
CREATE POLICY "Anyone can read leaderboard"
  ON user_leaderboard FOR SELECT
  USING (true);

CREATE POLICY "Server can write leaderboard"
  ON user_leaderboard FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Server can update leaderboard"
  ON user_leaderboard FOR UPDATE
  USING (true);

CREATE POLICY "Server can delete leaderboard"
  ON user_leaderboard FOR DELETE
  USING (true);

-- ============================================================
-- user_activities - Users read their own, server writes all
-- ============================================================
CREATE POLICY "Users can read their own activities"
  ON user_activities FOR SELECT
  USING (fid = COALESCE((auth.jwt() ->> 'fid')::integer, -1));

CREATE POLICY "Server can write user_activities"
  ON user_activities FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Server can update user_activities"
  ON user_activities FOR UPDATE
  USING (true);

CREATE POLICY "Server can delete user_activities"
  ON user_activities FOR DELETE
  USING (true);

-- ============================================================
-- token_claims - Users read their own, server writes all
-- ============================================================
CREATE POLICY "Users can read their own token claims"
  ON token_claims FOR SELECT
  USING (fid = COALESCE((auth.jwt() ->> 'fid')::integer, -1));

CREATE POLICY "Server can write token_claims"
  ON token_claims FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Server can update token_claims"
  ON token_claims FOR UPDATE
  USING (true);

CREATE POLICY "Server can delete token_claims"
  ON token_claims FOR DELETE
  USING (true);

-- ============================================================
-- claim_shares - Users read their own, server writes all
-- ============================================================
CREATE POLICY "Users can read their own claim shares"
  ON claim_shares FOR SELECT
  USING (fid = COALESCE((auth.jwt() ->> 'fid')::bigint, -1));

CREATE POLICY "Server can write claim_shares"
  ON claim_shares FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Server can update claim_shares"
  ON claim_shares FOR UPDATE
  USING (true);

CREATE POLICY "Server can delete claim_shares"
  ON claim_shares FOR DELETE
  USING (true);

-- ============================================================
-- notification_tokens - BLOCKED for all client access
-- Only server (service_role) can access these sensitive tokens
-- ============================================================
CREATE POLICY "Block all client reads on notification_tokens"
  ON notification_tokens FOR SELECT
  USING (false);

CREATE POLICY "Block all client inserts on notification_tokens"
  ON notification_tokens FOR INSERT
  WITH CHECK (false);

CREATE POLICY "Block all client updates on notification_tokens"
  ON notification_tokens FOR UPDATE
  USING (false);

CREATE POLICY "Block all client deletes on notification_tokens"
  ON notification_tokens FOR DELETE
  USING (false);
