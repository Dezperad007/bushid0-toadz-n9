-- Fix agent_subscriptions table to add missing status column
ALTER TABLE agent_subscriptions 
ADD COLUMN IF NOT EXISTS status text DEFAULT 'active';

-- Update existing records to have active status
UPDATE agent_subscriptions SET status = 'active' WHERE status IS NULL;

-- Create index for faster status lookups
CREATE INDEX IF NOT EXISTS idx_agent_subscriptions_status ON agent_subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_agent_subscriptions_wallet_status ON agent_subscriptions(wallet_address, status);
