# ToadTracker Claim Contract Deployment Guide

## Overview

The ToadTracker Claim Contract allows users to pay their own gas fees for claims instead of your distribution wallet paying $0.10-$0.25 per claim. All activity is tracked on-chain for Base Builder Rewards and Coinbase Developer Platform.

## Deployment Steps

### Step 1: Compile the Contract

You'll need to compile the Solidity contract to get the bytecode. Use one of these methods:

**Option A: Using Remix IDE (Easiest)**

1. Go to [remix.ethereum.org](https://remix.ethereum.org)
2. Create a new file `ToadTrackerClaim.sol`
3. Copy the contract code from `contracts/ToadTrackerClaim.sol`
4. Install OpenZeppelin contracts: Settings → Plugin Manager → activate "Solidity Compiler"
5. Go to "Solidity Compiler" tab
6. Select compiler version `0.8.20`
7. Click "Compile ToadTrackerClaim.sol"
8. Go to "Deploy & Run Transactions" tab
9. Select Environment: "Injected Provider - MetaMask" (make sure you're on Base network)
10. Connect your distribution wallet
11. Click "Deploy"
12. Copy the deployed contract address

**Option B: Using Hardhat**

\`\`\`bash
npm install --save-dev hardhat @openzeppelin/contracts
npx hardhat compile
npx hardhat run scripts/deploy.ts --network base
\`\`\`

### Step 2: Add Contract Address to Environment Variables

1. Go to your Vercel project settings
2. Add environment variable:
   - Key: `TOADTRACKER_CONTRACT_ADDRESS`
   - Value: `0x...` (your deployed contract address)
3. Redeploy your app

### Step 3: Fund the Contract with Tokens

The contract needs to hold tokens to distribute to users. Send tokens from your distribution wallet:

\`\`\`typescript
// Send tokens to contract address
TOBY: 0x4b5DdFe1e18427C8AE4EFf47D0f718F7c44E42B0
TABOSHI: 0x92fb77DF65EC793B87216F8DB7D3C3f124805c99
PATIENCE: 0xCf148D8E9455d95b309D57FC9d79c1A50B8D1d3f
BUSHID0TOADZ7: 0x28736234cb2d7b305ce07157f6bc07daca08f3b7
\`\`\`

Recommended initial amounts:
- 1,000,000 tokens of each (adjust based on expected usage)

### Step 4: Test a Claim

1. Make sure you have some points in the app
2. Click "Claim Random Element"
3. Your wallet will ask for approval for ~$0.01 + gas
4. User pays all fees (not your distribution wallet)
5. Transaction appears on BaseScan with ClaimProcessed event

## Contract Features

### User Claims
- Users pay $0.01 ETH fee + gas fees
- Atomic batch transaction (fee + token receipt)
- All activity tracked on-chain via events

### Admin Functions (Contract Owner Only)
- `withdrawFees()` - Collect accumulated fees
- `recoverTokens(address)` - Recover tokens from contract
- `batchClaim()` - Airdrop tokens to multiple users
- `pause()` / `unpause()` - Emergency controls

### Monitoring
- View contract on BaseScan: `https://basescan.org/address/YOUR_CONTRACT_ADDRESS`
- All `ClaimProcessed` events are visible on-chain
- Track total claims and fees collected

## Benefits

1. **Cost Savings**: Your wallet no longer pays $0.10-$0.25 per claim
2. **On-Chain Tracking**: All claims emit events for Base Builder Rewards
3. **Atomic Operations**: User pays fee + receives token in single transaction
4. **Fully Traceable**: Coinbase Developer Platform can track all activity

## Troubleshooting

**Contract deployment fails:**
- Make sure you're on Base network (Chain ID: 8453)
- Ensure wallet has enough ETH for gas

**Claims fail:**
- Check contract has sufficient token balance
- Verify contract address in environment variables
- Ensure user has enough ETH for fee + gas

**Events not appearing:**
- Contract may take a few minutes to index on BaseScan
- Check transaction was successful on BaseScan
