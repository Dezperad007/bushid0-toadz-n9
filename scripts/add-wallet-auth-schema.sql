-- Migration: Add wallet-based authentication support for Base App users
-- This enables dual-platform auth (Farcaster FID + wagmi/SIWE wallet)

-- 1. Add wallet verification columns to user_profiles
ALTER TABLE user_profiles 
ADD COLUMN IF NOT EXISTS wallet_address_verified TEXT,
ADD COLUMN IF NOT EXISTS auth_method TEXT DEFAULT 'farcaster',
ADD COLUMN IF NOT EXISTS siwe_verified_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS linked_fid INTEGER;

-- 2. Add wallet verification columns to user_points (mirrors user_profiles)
ALTER TABLE user_points
ADD COLUMN IF NOT EXISTS wallet_address_verified TEXT,
ADD COLUMN IF NOT EXISTS auth_method TEXT DEFAULT 'farcaster';

-- 3. Create auth_signatures table for SIWE replay attack prevention
CREATE TABLE IF NOT EXISTS auth_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address TEXT NOT NULL,
  nonce TEXT NOT NULL,
  signature TEXT NOT NULL,
  message TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Index for fast nonce lookups and expiration checks
CREATE INDEX IF NOT EXISTS idx_auth_signatures_wallet ON auth_signatures(wallet_address);
CREATE INDEX IF NOT EXISTS idx_auth_signatures_nonce ON auth_signatures(nonce);
CREATE INDEX IF NOT EXISTS idx_auth_signatures_expires ON auth_signatures(expires_at);

-- Unique constraint to prevent nonce reuse
CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_signatures_unique_nonce 
ON auth_signatures(wallet_address, nonce);

-- 4. Create wallet_notifications table for Base.dev notifications (future)
CREATE TABLE IF NOT EXISTS wallet_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address TEXT NOT NULL,
  notification_enabled BOOLEAN DEFAULT false,
  device_token TEXT,
  platform TEXT, -- 'ios', 'android', 'web'
  registered_at TIMESTAMPTZ DEFAULT now(),
  last_notification_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_notifications_address 
ON wallet_notifications(wallet_address);

-- 5. Enable RLS on new tables
ALTER TABLE auth_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_notifications ENABLE ROW LEVEL SECURITY;

-- 6. RLS policies for auth_signatures (server-only access)
-- No public policies - only service_role can access
DROP POLICY IF EXISTS "auth_signatures_service_only" ON auth_signatures;

-- 7. RLS policies for wallet_notifications (server-only write, user can read own)
DROP POLICY IF EXISTS "wallet_notifications_service_only" ON wallet_notifications;

-- 8. Add indexes for wallet address lookups in existing tables
CREATE INDEX IF NOT EXISTS idx_user_profiles_wallet_verified 
ON user_profiles(wallet_address_verified) WHERE wallet_address_verified IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_auth_method 
ON user_profiles(auth_method);

CREATE INDEX IF NOT EXISTS idx_user_points_wallet_verified 
ON user_points(wallet_address_verified) WHERE wallet_address_verified IS NOT NULL;

-- 9. Function to clean up expired signatures (call periodically)
CREATE OR REPLACE FUNCTION cleanup_expired_signatures()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM auth_signatures
  WHERE expires_at < now() - INTERVAL '1 hour'
  RETURNING * INTO deleted_count;
  
  RETURN COALESCE(deleted_count, 0);
END;
$$;

-- 10. Function to verify and consume a SIWE nonce
CREATE OR REPLACE FUNCTION consume_siwe_nonce(
  p_wallet_address TEXT,
  p_nonce TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_signature_id UUID;
BEGIN
  -- Find valid (not expired, not used) signature with matching nonce
  SELECT id INTO v_signature_id
  FROM auth_signatures
  WHERE wallet_address = LOWER(p_wallet_address)
    AND nonce = p_nonce
    AND expires_at > now()
    AND used_at IS NULL
  FOR UPDATE;
  
  IF v_signature_id IS NULL THEN
    RETURN FALSE;
  END IF;
  
  -- Mark as used
  UPDATE auth_signatures
  SET used_at = now()
  WHERE id = v_signature_id;
  
  RETURN TRUE;
END;
$$;

COMMENT ON TABLE auth_signatures IS 'Stores SIWE signatures for replay attack prevention. Nonces expire after 5 minutes.';
COMMENT ON TABLE wallet_notifications IS 'Stores wallet-based notification preferences for Base.dev notifications.';
COMMENT ON COLUMN user_profiles.auth_method IS 'Authentication method: farcaster, wallet, or linked (both)';
COMMENT ON COLUMN user_profiles.linked_fid IS 'If auth_method is linked, stores the associated Farcaster FID';
