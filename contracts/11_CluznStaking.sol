// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// Stake CLZN and earn USDG from real protocol fees, streamed over seven days. No lock-up.
contract CluznStaking is CluznAccess, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant REWARDER_ROLE = keccak256("REWARDER_ROLE");
    uint256 public constant DURATION = 7 days;
    uint256 private constant PRECISION = 1e36;

    IERC20 public immutable clzn;
    IERC20 public immutable usdg;

    uint256 public totalStaked;
    uint256 public rewardRate; // USDG per second, scaled by PRECISION
    uint256 public periodFinish;
    uint256 public lastUpdate;
    uint256 public rewardPerTokenStored;
    mapping(address => uint256) public balanceOf;
    mapping(address => uint256) public paidPerToken;
    mapping(address => uint256) public rewards;

    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount);
    event Claimed(address indexed user, uint256 amount);
    event RewardAdded(uint256 amount, uint256 periodFinish);

    constructor(address admin, address clzn_, address usdg_) CluznAccess(admin) {
        if (clzn_ == address(0) || usdg_ == address(0) || clzn_ == usdg_) revert BadValue();
        clzn = IERC20(clzn_);
        usdg = IERC20(usdg_);
        lastUpdate = block.timestamp;
    }

    function rewardPerToken() public view returns (uint256) {
        uint256 end = Math.min(block.timestamp, periodFinish);
        if (totalStaked == 0 || end <= lastUpdate) return rewardPerTokenStored;
        return rewardPerTokenStored + Math.mulDiv(end - lastUpdate, rewardRate, totalStaked);
    }

    function earned(address user) public view returns (uint256) {
        return rewards[user] + Math.mulDiv(balanceOf[user], rewardPerToken() - paidPerToken[user], PRECISION);
    }

    function _update(address user) private {
        if (totalStaked == 0) {
            // Nobody is staked, so the stream waits instead of paying nobody.
            if (periodFinish > lastUpdate) periodFinish = block.timestamp + (periodFinish - lastUpdate);
        } else {
            rewardPerTokenStored = rewardPerToken();
        }
        lastUpdate = block.timestamp;
        if (user != address(0)) {
            rewards[user] = earned(user);
            paidPerToken[user] = rewardPerTokenStored;
        }
    }

    function stake(uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert BadValue();
        _update(msg.sender);
        uint256 before = clzn.balanceOf(address(this));
        clzn.safeTransferFrom(msg.sender, address(this), amount);
        uint256 got = clzn.balanceOf(address(this)) - before;
        totalStaked += got;
        balanceOf[msg.sender] += got;
        emit Staked(msg.sender, got);
    }

    function unstake(uint256 amount) external nonReentrant {
        if (amount == 0 || amount > balanceOf[msg.sender]) revert BadValue();
        _update(msg.sender);
        totalStaked -= amount;
        balanceOf[msg.sender] -= amount;
        clzn.safeTransfer(msg.sender, amount);
        emit Unstaked(msg.sender, amount);
    }

    function claim() external nonReentrant returns (uint256 amount) {
        _update(msg.sender);
        amount = rewards[msg.sender];
        rewards[msg.sender] = 0;
        usdg.safeTransfer(msg.sender, amount);
        emit Claimed(msg.sender, amount);
    }

    function addReward(uint256 amount) external nonReentrant onlyRole(REWARDER_ROLE) {
        _update(address(0));
        usdg.safeTransferFrom(msg.sender, address(this), amount);
        uint256 left = periodFinish > block.timestamp ? (periodFinish - block.timestamp) * rewardRate : 0;
        rewardRate = (amount * PRECISION + left) / DURATION;
        periodFinish = block.timestamp + DURATION;
        emit RewardAdded(amount, periodFinish);
    }
}
