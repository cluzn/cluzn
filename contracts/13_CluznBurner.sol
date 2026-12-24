// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// Buys CLZN with protocol USDG through an approved swap router and burns all of it.
contract CluznBurner is CluznAccess, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant KEEPER_ROLE = keccak256("KEEPER_ROLE");
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    IERC20 public immutable usdg;
    IERC20 public immutable clzn;
    uint256 public maxPerBuy = 100e6;
    uint256 public cooldown = 6 hours;
    uint256 public lastBuy;
    uint256 public totalSpent;
    uint256 public totalBurnt;
    mapping(address => bool) public allowedRouter;

    event RouterAllowed(address indexed router, bool allowed);
    event LimitsSet(uint256 maxPerBuy, uint256 cooldown);
    event BoughtAndBurnt(address indexed router, uint256 usdgSpent, uint256 clznBurnt);

    error RouterNotAllowed();
    error TooSoon();
    error SwapFailed();
    error TooLittleReceived(uint256 got);
    error SpentTooMuch();

    constructor(address admin, address usdg_, address clzn_) CluznAccess(admin) {
        if (usdg_ == address(0) || clzn_ == address(0)) revert ZeroAddress();
        usdg = IERC20(usdg_);
        clzn = IERC20(clzn_);
    }

    function setRouter(address router, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (router.code.length == 0 || router == address(usdg) || router == address(clzn)) revert BadValue();
        allowedRouter[router] = allowed;
        emit RouterAllowed(router, allowed);
    }

    function setLimits(uint256 maxPerBuy_, uint256 cooldown_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxPerBuy = maxPerBuy_;
        cooldown = cooldown_;
        emit LimitsSet(maxPerBuy_, cooldown_);
    }

    /// `minOut` must come from a fresh quote. The balance checks below do not trust the router.
    function buyAndBurn(address router, bytes calldata data, uint256 amountIn, uint256 minOut)
        external
        nonReentrant
        whenNotPaused
        onlyRole(KEEPER_ROLE)
        returns (uint256 got)
    {
        if (!allowedRouter[router]) revert RouterNotAllowed();
        if (block.timestamp < lastBuy + cooldown) revert TooSoon();
        if (amountIn == 0 || amountIn > maxPerBuy || minOut == 0) revert BadValue();
        lastBuy = block.timestamp;

        uint256 usdgBefore = usdg.balanceOf(address(this));
        uint256 clznBefore = clzn.balanceOf(address(this));
        usdg.forceApprove(router, amountIn);
        (bool ok,) = router.call(data);
        if (!ok) revert SwapFailed();
        usdg.forceApprove(router, 0);

        uint256 usdgAfter = usdg.balanceOf(address(this));
        if (usdgAfter + amountIn < usdgBefore) revert SpentTooMuch();
        got = clzn.balanceOf(address(this)) - clznBefore;
        if (got < minOut) revert TooLittleReceived(got);

        uint256 spent = usdgBefore > usdgAfter ? usdgBefore - usdgAfter : 0;
        totalSpent += spent;
        totalBurnt += got;
        clzn.safeTransfer(DEAD, got);
        emit BoughtAndBurnt(router, spent, got);
    }
}
