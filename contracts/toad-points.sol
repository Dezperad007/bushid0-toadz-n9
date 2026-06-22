// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title ToadPoints - Permanent on-chain points storage by Farcaster FID
/// @notice Stores points per Farcaster FID forever. Provides enumeration for leaderboards.
/// @dev Owner-controlled awarding. Consider adding a signature-based flow later if you want relayers.
contract ToadPoints {
    address public owner;

    // points per Farcaster FID
    mapping(uint256 => uint256) public points;

    // enumeration
    uint256[] private _fids;
    mapping(uint256 => bool) private _seen;

    event PointsAwarded(uint256 indexed fid, uint256 amount, string reason, address indexed caller, uint256 newTotal);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error ZeroAmount();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "new owner is zero");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /// @notice Award points to a FID. Creates the FID entry if new.
    function awardPoints(uint256 fid, uint256 amount, string calldata reason) external onlyOwner {
        if (amount == 0) revert ZeroAmount();
        if (!_seen[fid]) {
            _seen[fid] = true;
            _fids.push(fid);
        }
        uint256 newTotal = points[fid] + amount;
        points[fid] = newTotal;
        emit PointsAwarded(fid, amount, reason, msg.sender, newTotal);
    }

    /// @notice Batch read points for multiple FIDs.
    function getPointsBatch(uint256[] calldata fids) external view returns (uint256[] memory out) {
        out = new uint256[](fids.length);
        for (uint256 i = 0; i < fids.length; i++) {
            out[i] = points[fids[i]];
        }
    }

    /// @notice Total number of FIDs ever seen.
    function totalFids() external view returns (uint256) {
        return _fids.length;
    }

    /// @notice Return a slice of the FID list for pagination.
    function getFids(uint256 offset, uint256 limit) external view returns (uint256[] memory slice) {
        uint256 len = _fids.length;
        if (offset >= len) return new uint256[](0);
        uint256 end = offset + limit;
        if (end > len) end = len;
        uint256 size = end - offset;
        slice = new uint256[](size);
        for (uint256 i = 0; i < size; i++) {
            slice[i] = _fids[offset + i];
        }
    }
}
