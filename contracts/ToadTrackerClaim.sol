// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/security/Pausable.sol";

/**
 * @title ToadTrackerClaim
 * @dev Smart contract for ToadTracker claims where users pay gas fees
 * Supports weighted token distribution based on points earned
 * Tracks all activity on-chain for Base Builder Rewards
 */
contract ToadTrackerClaim is Ownable, ReentrancyGuard, Pausable {
    // Token addresses for the four elemental tokens
    address public constant TOBY = 0x4b5DdFe1e18427C8AE4EFf47D0f718F7c44E42B0;
    address public constant TABOSHI = 0x92fb77DF65EC793B87216F8DB7D3C3f124805c99;
    address public constant PATIENCE = 0xCf148D8E9455d95b309D57FC9d79c1A50B8D1d3f;
    address public constant BUSHID0TOADZ7 = 0x28736234cb2d7b305ce07157f6bc07daca08f3b7;

    // Scam token address to block
    address public constant SCAM_TOKEN = 0x1e358596f48420fe4cd147dcc850661632125e21; // @TronVanity88_bot

    // Claim fee: 0.00001 ETH ($0.01)
    uint256 public constant CLAIM_FEE = 0.00001 ether;
    
    // Points to dollar conversion: 777 points = $0.02
    uint256 public constant POINTS_PER_CENT = 38850; // 777 / 0.02 = 38850 points per dollar
    
    // Events for tracking (important for Base Builder Rewards)
    event ClaimProcessed(
        address indexed user,
        address indexed tokenAddress,
        uint256 amount,
        uint256 pointsUsed,
        uint256 feeCollected
    );
    
    event FeesWithdrawn(address indexed owner, uint256 amount);
    event TokensRecovered(address indexed token, uint256 amount);

    // Track total claims and fees
    uint256 public totalClaims;
    uint256 public totalFeesCollected;
    
    constructor() {
        // Contract is owned by the deployment wallet
        _transferOwnership(msg.sender);
    }

    /**
     * @dev Claim tokens based on points earned
     * User pays claim fee + gas fees
     * @param points Number of points the user has earned
     * @param tokenAddress Address of the token to claim
     * @param tokenAmount Amount of tokens to receive (calculated off-chain)
     */
    function claim(
        uint256 points,
        address tokenAddress,
        uint256 tokenAmount
    ) external payable nonReentrant whenNotPaused {
        require(msg.value >= CLAIM_FEE, "Insufficient claim fee");
        require(points > 0, "Must have points to claim");
        require(tokenAmount > 0, "Token amount must be greater than 0");
        require(
            tokenAddress == TOBY || 
            tokenAddress == TABOSHI || 
            tokenAddress == PATIENCE || 
            tokenAddress == BUSHID0TOADZ7,
            "Invalid token address"
        );

        IERC20 scamToken = IERC20(SCAM_TOKEN);
        require(
            scamToken.balanceOf(msg.sender) == 0,
            "Wallet flagged: Cannot claim from this address"
        );

        // Check contract has enough tokens
        IERC20 token = IERC20(tokenAddress);
        require(
            token.balanceOf(address(this)) >= tokenAmount,
            "Insufficient token balance in contract"
        );

        // Transfer tokens to user
        require(
            token.transfer(msg.sender, tokenAmount),
            "Token transfer failed"
        );

        // Update stats
        totalClaims++;
        totalFeesCollected += msg.value;

        // Emit event for tracking (Base Builder Rewards reads these)
        emit ClaimProcessed(
            msg.sender,
            tokenAddress,
            tokenAmount,
            points,
            msg.value
        );

        // Refund excess ETH if user sent more than required
        if (msg.value > CLAIM_FEE) {
            (bool refundSuccess, ) = msg.sender.call{value: msg.value - CLAIM_FEE}("");
            require(refundSuccess, "Refund failed");
        }
    }

    /**
     * @dev Batch claim for multiple users (admin only, for airdrops)
     * @param users Array of user addresses
     * @param tokenAddresses Array of token addresses
     * @param amounts Array of token amounts
     */
    function batchClaim(
        address[] calldata users,
        address[] calldata tokenAddresses,
        uint256[] calldata amounts
    ) external onlyOwner nonReentrant {
        require(
            users.length == tokenAddresses.length && users.length == amounts.length,
            "Array lengths must match"
        );

        for (uint256 i = 0; i < users.length; i++) {
            address tokenAddress = tokenAddresses[i];
            uint256 amount = amounts[i];
            
            IERC20 token = IERC20(tokenAddress);
            require(
                token.transfer(users[i], amount),
                "Batch transfer failed"
            );
        }
    }

    /**
     * @dev Withdraw collected fees (owner only)
     */
    function withdrawFees() external onlyOwner {
        uint256 balance = address(this).balance;
        require(balance > 0, "No fees to withdraw");

        (bool success, ) = owner().call{value: balance}("");
        require(success, "Withdrawal failed");

        emit FeesWithdrawn(owner(), balance);
    }

    /**
     * @dev Recover tokens sent to contract (owner only)
     * @param tokenAddress Address of token to recover
     */
    function recoverTokens(address tokenAddress) external onlyOwner {
        IERC20 token = IERC20(tokenAddress);
        uint256 balance = token.balanceOf(address(this));
        require(balance > 0, "No tokens to recover");

        require(token.transfer(owner(), balance), "Recovery failed");

        emit TokensRecovered(tokenAddress, balance);
    }

    /**
     * @dev Pause contract in case of emergency
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @dev Unpause contract
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /**
     * @dev Check contract token balances
     */
    function getTokenBalance(address tokenAddress) external view returns (uint256) {
        return IERC20(tokenAddress).balanceOf(address(this));
    }

    // Allow contract to receive ETH
    receive() external payable {}
}
