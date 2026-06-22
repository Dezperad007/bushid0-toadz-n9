'use client'

import { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ExternalLink, Copy, CheckCircle2 } from 'lucide-react'

export default function DeployContractPage() {
  const [contractAddress, setContractAddress] = useState('')
  const [copied, setCopied] = useState(false)

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const contractCode = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/security/Pausable.sol";

contract ToadTrackerClaim is Ownable, ReentrancyGuard, Pausable {
    // Fee required for claims (0.00001 ETH = $0.01 at ~$1000 ETH)
    uint256 public constant CLAIM_FEE = 0.00001 ether;
    
    // Events for tracking (Base Builder Rewards)
    event ClaimProcessed(
        address indexed user,
        address indexed tokenAddress,
        uint256 tokenAmount,
        uint256 points,
        uint256 feeAmount,
        uint256 timestamp
    );
    
    event TokensDeposited(address indexed tokenAddress, uint256 amount);
    event FeeWithdrawn(address indexed owner, uint256 amount);
    
    constructor() Ownable(msg.sender) {}
    
    /**
     * @dev Process a claim: user pays fee + receives tokens atomically
     * @param points User's accumulated points
     * @param tokenAddress Token to distribute
     * @param tokenAmount Amount of tokens to send
     */
    function claim(
        uint256 points,
        address tokenAddress,
        uint256 tokenAmount
    ) external payable nonReentrant whenNotPaused {
        require(msg.value >= CLAIM_FEE, "Insufficient fee");
        require(points > 0, "No points to claim");
        require(tokenAmount > 0, "Invalid token amount");
        
        IERC20 token = IERC20(tokenAddress);
        uint256 contractBalance = token.balanceOf(address(this));
        require(contractBalance >= tokenAmount, "Insufficient token balance");
        
        // Transfer tokens to user
        require(token.transfer(msg.sender, tokenAmount), "Token transfer failed");
        
        // Emit event for tracking
        emit ClaimProcessed(
            msg.sender,
            tokenAddress,
            tokenAmount,
            points,
            msg.value,
            block.timestamp
        );
    }
    
    /**
     * @dev Get token balance in contract
     */
    function getTokenBalance(address tokenAddress) external view returns (uint256) {
        return IERC20(tokenAddress).balanceOf(address(this));
    }
    
    /**
     * @dev Withdraw collected fees (owner only)
     */
    function withdrawFees() external onlyOwner {
        uint256 balance = address(this).balance;
        require(balance > 0, "No fees to withdraw");
        
        (bool success, ) = owner().call{value: balance}("");
        require(success, "Withdrawal failed");
        
        emit FeeWithdrawn(owner(), balance);
    }
    
    /**
     * @dev Emergency token recovery (owner only)
     */
    function recoverTokens(address tokenAddress, uint256 amount) external onlyOwner {
        IERC20(tokenAddress).transfer(owner(), amount);
    }
    
    /**
     * @dev Pause contract (owner only)
     */
    function pause() external onlyOwner {
        _pause();
    }
    
    /**
     * @dev Unpause contract (owner only)
     */
    function unpause() external onlyOwner {
        _unpause();
    }
    
    receive() external payable {}
}`

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-900 via-teal-800 to-cyan-900 p-4">
      <div className="max-w-4xl mx-auto pt-20 space-y-6">
        <Card className="bg-white/10 backdrop-blur-lg border-white/20">
          <CardHeader>
            <CardTitle className="text-2xl text-white">Deploy ToadTracker Claim Contract</CardTitle>
            <CardDescription className="text-white/70">
              Use Remix IDE to compile and deploy the contract to Base network
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <Alert>
              <AlertDescription className="text-sm">
                <strong>Why this contract?</strong>
                <ul className="list-disc list-inside mt-2 space-y-1 ml-2">
                  <li>Users pay their own gas fees (saves you $0.10-$0.25 per claim)</li>
                  <li>Atomic batch transactions: fee payment + token receipt in one transaction</li>
                  <li>All claims emit events for Base Builder Rewards tracking</li>
                  <li>Your distribution wallet remains the owner</li>
                </ul>
              </AlertDescription>
            </Alert>

            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-white">Step 1: Copy Contract Code</h3>
              <div className="relative">
                <pre className="bg-black/40 text-white/90 p-4 rounded-lg overflow-x-auto text-xs max-h-96 overflow-y-auto">
                  {contractCode}
                </pre>
                <Button
                  size="sm"
                  variant="outline"
                  className="absolute top-2 right-2"
                  onClick={() => copyToClipboard(contractCode)}
                >
                  {copied ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Copied!' : 'Copy'}
                </Button>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-white">Step 2: Deploy via Remix IDE</h3>
              <ol className="list-decimal list-inside space-y-3 text-white/90 ml-2">
                <li>
                  Go to{' '}
                  <a
                    href="https://remix.ethereum.org"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-1"
                  >
                    Remix IDE <ExternalLink className="w-3 h-3" />
                  </a>
                </li>
                <li>Create a new file: <code className="bg-white/20 px-1 rounded">ToadTrackerClaim.sol</code></li>
                <li>Paste the contract code above</li>
                <li>Click "Solidity Compiler" tab (left sidebar)</li>
                <li>Select compiler version: <strong>0.8.20+</strong></li>
                <li>Click "Compile ToadTrackerClaim.sol"</li>
                <li>Click "Deploy & Run Transactions" tab</li>
                <li>
                  Set Environment to: <strong>Injected Provider - MetaMask</strong>
                  <p className="text-sm text-white/70 ml-6 mt-1">Make sure your wallet is connected to Base network</p>
                </li>
                <li>Click "Deploy" and confirm in your wallet</li>
                <li>Copy the deployed contract address below</li>
              </ol>
            </div>

            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-white">Step 3: Save Contract Address</h3>
              <div className="space-y-3">
                <input
                  type="text"
                  placeholder="Paste deployed contract address here..."
                  value={contractAddress}
                  onChange={(e) => setContractAddress(e.target.value)}
                  className="w-full bg-black/40 text-white border border-white/20 rounded-lg px-4 py-2 focus:outline-none focus:border-white/40"
                />
                {contractAddress && (
                  <Alert className="border-green-500 bg-green-500/10">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                    <AlertDescription className="text-white">
                      <strong>Next Steps:</strong>
                      <ol className="list-decimal list-inside mt-2 space-y-1 ml-2 text-sm">
                        <li>Add this to Vercel env vars: <code className="bg-white/20 px-1 rounded">TOADTRACKER_CONTRACT_ADDRESS={contractAddress}</code></li>
                        <li>Send tokens to contract address:
                          <ul className="list-disc list-inside ml-6 mt-1">
                            <li>TOBY: 0x4b5DdFe1e18427C8AE4EFf47D0f718F7c44E42B0</li>
                            <li>TABOSHI: 0x92fb77DF65EC793B87216F8DB7D3C3f124805c99</li>
                            <li>PATIENCE: 0xCf148D8E9455d95b309D57FC9d79c1A50B8D1d3f</li>
                            <li>BUSHID0TOADZ7: 0x28736234cb2d7b305ce07157f6bc07daca08f3b7</li>
                          </ul>
                        </li>
                        <li>Redeploy your app to use the new contract</li>
                      </ol>
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </div>

            <Alert>
              <AlertDescription className="text-sm text-white/90">
                <strong>Contract Address:</strong> {contractAddress || 'Not deployed yet'}
                <br />
                <strong>View on BaseScan:</strong>{' '}
                {contractAddress ? (
                  <a
                    href={`https://basescan.org/address/${contractAddress}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-1"
                  >
                    {contractAddress.slice(0, 6)}...{contractAddress.slice(-4)} <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  'N/A'
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
