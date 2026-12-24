// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

interface ICluznStaking {
    function addReward(uint256 amount) external;
}

/// Collects protocol USDG and splits it between stakers, buy-and-burn and the treasury.
contract CluznRouter is CluznAccess, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdg;
    address public staking;
    address public burner;
    address public treasury;
    uint16 public stakingBps = 5_000;
    uint16 public burnBps = 2_000; // the treasury gets the rest

    /// A daily limit and a minimum, so nobody can keep stretching the staking stream with dust.
    uint256 public minDistribution = 10e6;
    uint256 public lastDistribution;
    uint256 public totalDistributed;

    event Distributed(uint256 toStakers, uint256 toBurner, uint256 toTreasury);
    event TargetsSet(address staking, address burner, address treasury);
    event SplitSet(uint16 stakingBps, uint16 burnBps, uint256 minDistribution);

    error TooSoon();
    error TooSmall();
    error TargetsMissing();

    constructor(address admin, address usdg_) CluznAccess(admin) {
        if (usdg_ == address(0)) revert ZeroAddress();
        usdg = IERC20(usdg_);
    }

    function setTargets(address staking_, address burner_, address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (staking_ == address(0) || burner_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        staking = staking_;
        burner = burner_;
        treasury = treasury_;
        emit TargetsSet(staking_, burner_, treasury_);
    }

    function setSplit(uint16 stakingBps_, uint16 burnBps_, uint256 minDistribution_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (uint256(stakingBps_) + burnBps_ > BPS) revert BadValue();
        stakingBps = stakingBps_;
        burnBps = burnBps_;
        minDistribution = minDistribution_;
        emit SplitSet(stakingBps_, burnBps_, minDistribution_);
    }

    function distribute() external nonReentrant whenNotPaused {
        if (treasury == address(0)) revert TargetsMissing();
        if (block.timestamp < lastDistribution + 1 days) revert TooSoon();
        uint256 bal = usdg.balanceOf(address(this));
        if (bal == 0 || bal < minDistribution) revert TooSmall();
        lastDistribution = block.timestamp;
        totalDistributed += bal;
        uint256 a = Math.mulDiv(bal, stakingBps, BPS);
        uint256 b = Math.mulDiv(bal, burnBps, BPS);
        if (a > 0) {
            usdg.forceApprove(staking, a);
            ICluznStaking(staking).addReward(a);
        }
        if (b > 0) usdg.safeTransfer(burner, b);
        if (bal > a + b) usdg.safeTransfer(treasury, bal - a - b);
        emit Distributed(a, b, bal - a - b);
    }
}
