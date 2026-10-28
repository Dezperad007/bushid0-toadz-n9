-- Create agent_subscriptions table to track USDC subscription payments
CREATE TABLE IF NOT EXISTS agent_subscriptions (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  wallet_address text NOT NULL,
  fid integer,
  tx_hash text NOT NULL UNIQUE,
  amount_usdc numeric(10, 6) NOT NULL,
  fee_amount_usdc numeric(10, 6) NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  chain_id integer DEFAULT 8453,
  verified boolean DEFAULT false,
  verified_at timestamp with time zone
);

-- Index for fast lookups
CREATE INDEX IF NOT EXISTS idx_agent_subscriptions_wallet ON agent_subscriptions(wallet_address);
CREATE INDEX IF NOT EXISTS idx_agent_subscriptions_fid ON agent_subscriptions(fid);
CREATE INDEX IF NOT EXISTS idx_agent_subscriptions_expires ON agent_subscriptions(expires_at);

-- RLS off - server-only access
ALTER TABLE agent_subscriptions DISABLE ROW LEVEL SECURITY;
