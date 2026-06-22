# On-Chain Leaderboard: Deploy & Wire Up

1) Deploy the contract to Base (recommended: Base Sepolia for testing)
- File: contracts/toad-points.sol
- Use Foundry or Hardhat to compile and deploy. Example Foundry commands:

forge create --rpc-url https://base-sepolia.g.alchemy.com/v2/$ALCHEMY_API_KEY \
  --private-key $DISTRIBUTION_WALLET_PRIVATE_KEY \
  contracts/toad-points.sol:ToadPoints

- Note the deployed address and set it as TOAD_POINTS_ADDRESS in Vercel.

2) Required environment variables
- TOAD_POINTS_ADDRESS = 0xYourDeployedContract
- ALCHEMY_API_KEY = your Alchemy key
- DISTRIBUTION_WALLET_PRIVATE_KEY = wallet that will own the contract (and send award txs)
- BASE_NETWORK = sepolia (for test) or mainnet

3) Award points on-chain
POST /api/onchain/award
{
  "fid": 12345,
  "amount": 100,
  "reason": "market_refresh"
}

4) Read leaderboard from chain
GET /api/onchain/leaderboard?page=1&limit=50

This returns paginated FIDs with their on-chain totals, sorted and optionally enriched with Farcaster profile data.
