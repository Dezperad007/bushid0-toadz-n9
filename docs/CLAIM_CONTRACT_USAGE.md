# ToadTracker Claim Contract Integration

## Contract Address
- **Base Network**: `0xd9145CCE52D386f254917e481eB44e9943F39138`
- **Owner**: `0xAF3Ef1251132c81decA221561B8E07C78Fe4A146` (Your distribution wallet)

## How It Works

### Old System (Expensive)
1. User clicks claim
2. **Backend distribution wallet sends tokens** 
3. **Your wallet pays $0.10-$0.25 in gas fees per claim**

### New System (Users Pay)
1. User clicks claim
2. Backend calculates token amount
3. **User's wallet executes contract transaction**
4. **User pays ~$0.02-$0.03 in gas fees + $0.00001 ETH claim fee**
5. Contract sends tokens to user
6. All tracked on-chain for Base Builder Rewards

## Benefits
- **Save Money**: Users pay their own gas fees instead of your wallet
- **On-Chain Tracking**: All claims visible on BaseScan for rewards programs
- **Coinbase & Base Rewards**: Fully trackable for developer incentives
- **Transparent**: Every claim is a public transaction

## Next Steps
1. **Fund the Contract** with your four tokens:
   - Send TOBY to contract address
   - Send TABOSHI to contract address
   - Send PATIENCE to contract address  
   - Send BUSHID0TOADZ7 to contract address

2. **Test a Claim**:
   - Earn some points in the app
   - Click claim button
   - Approve transaction in wallet
   - User pays gas (~$0.02-0.03)
   - Receive random token!

3. **Monitor**:
   - View all claims on BaseScan: `https://basescan.org/address/0xd9145CCE52D386f254917e481eB44e9943F39138`
   - Track fees collected
   - Withdraw fees anytime as contract owner
