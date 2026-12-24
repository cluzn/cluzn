// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts@5.4.0/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts@5.4.0/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts@5.4.0/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts@5.4.0/utils/math/Math.sol";

interface ICluznRegistry {
    function walletOf(uint256 agentId) external view returns (address);
    function ownerOf(uint256 agentId) external view returns (address);
    function canBorrow(uint256 agentId) external view returns (bool);
    function controls(address account, uint256 agentId) external view returns (bool);
}

interface ICluznScore {
    function recordRepayment(uint256 agentId, uint256 principal, uint256 heldFor, bool onTime) external;
    function recordDefault(uint256 agentId, uint256 owed) external;
    function repaidLoans(uint256 agentId) external view returns (uint256);
    function defaults(uint256 agentId) external view returns (uint256);
    function scoreOf(uint256 agentId) external view returns (uint256);
}

interface ICluznPool {
    function openLine(uint256 agentId, uint128 limit, uint16 feeBps, uint32 term) external returns (uint256 lineId);
    function closeLine(uint256 lineId) external;
    function debtOf(uint256 lineId) external view returns (uint256);
}

interface ICluznBacker {
    /// Must send at least `owed` USDG to the pool before returning.
    function onDefault(uint256 lineId, uint256 owed) external;
}

/// Shared roles. PAUSER can only stop things; only the admin (the timelock after launch) can start them again.
abstract contract CluznAccess is AccessControl, Pausable {
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    uint256 internal constant BPS = 10_000;

    error ZeroAddress();
    error BadValue();

    constructor(address admin) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}

/// Every credit line in Cluzn is backed by USDG that already sits in one of these contracts.
/// The full worst case (limit + fee) is locked when the line opens, so a default is paid from
/// money that is already here and never from the lenders.
abstract contract CluznBacker is CluznAccess, ReentrancyGuard, ICluznBacker {
    using SafeERC20 for IERC20;

    uint256 public constant EPOCH = 7 days;

    IERC20 public immutable usdg;
    ICluznPool public immutable pool;
    ICluznRegistry public immutable registry;

    uint16 public feeBps = 200; // flat fee per loan, 2%
    uint32 public term = 30 days;
    uint256 public epochLimit; // new lines allowed per 7 days, in USDG
    uint256 public lockedCoverage;
    mapping(uint256 lineId => uint256) public coverageOf;
    mapping(uint256 epoch => uint256) public openedInEpoch;
    mapping(uint256 lineId => Budget) private _budget;

    struct Budget {
        uint128 epoch;
        uint128 limit;
    }

    event CoverageFunded(address indexed from, uint256 amount);
    event CoverageWithdrawn(address indexed to, uint256 amount);
    event TermsSet(uint16 feeBps, uint32 term, uint256 epochLimit);
    event DefaultCovered(uint256 indexed lineId, uint256 owed);

    error OnlyPool();
    error NotEnoughCoverage(uint256 free, uint256 needed);
    error EpochLimitReached();
    error NotYours();

    constructor(address admin, address usdg_, address pool_, address registry_, uint256 epochLimit_) CluznAccess(admin) {
        if (usdg_ == address(0) || pool_ == address(0) || registry_ == address(0)) revert ZeroAddress();
        usdg = IERC20(usdg_);
        pool = ICluznPool(pool_);
        registry = ICluznRegistry(registry_);
        epochLimit = epochLimit_;
    }

    /// USDG held here that belongs to someone else and must not be counted as coverage.
    function _reserved() internal view virtual returns (uint256) {
        return 0;
    }

    function freeCoverage() public view returns (uint256) {
        uint256 used = lockedCoverage + _reserved();
        uint256 bal = usdg.balanceOf(address(this));
        return bal > used ? bal - used : 0;
    }

    /// Coverage needed for a line: the limit plus the fee, rounded up.
    function coverageFor(uint256 limit) public view returns (uint256) {
        return limit + Math.mulDiv(limit, feeBps, BPS, Math.Rounding.Ceil);
    }

    function fundCoverage(uint256 amount) external nonReentrant {
        usdg.safeTransferFrom(msg.sender, address(this), amount);
        emit CoverageFunded(msg.sender, amount);
    }

    function withdrawCoverage(address to, uint256 amount) external nonReentrant onlyRole(DEFAULT_ADMIN_ROLE) {
        if (to == address(0)) revert ZeroAddress();
        uint256 free = freeCoverage();
        if (amount > free) revert NotEnoughCoverage(free, amount);
        usdg.safeTransfer(to, amount);
        emit CoverageWithdrawn(to, amount);
    }

    function setTerms(uint16 feeBps_, uint32 term_, uint256 epochLimit_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (feeBps_ > 1_000 || term_ < 1 days || term_ > 180 days) revert BadValue();
        feeBps = feeBps_;
        term = term_;
        epochLimit = epochLimit_;
        emit TermsSet(feeBps_, term_, epochLimit_);
    }

    function _open(uint256 agentId, uint128 limit) internal returns (uint256 lineId) {
        uint256 epoch = block.timestamp / EPOCH;
        uint256 opened = openedInEpoch[epoch] + limit;
        if (opened > epochLimit) revert EpochLimitReached();
        openedInEpoch[epoch] = opened;

        uint256 need = coverageFor(limit);
        uint256 free = freeCoverage();
        if (need > free) revert NotEnoughCoverage(free, need);
        lockedCoverage += need;
        lineId = pool.openLine(agentId, limit, feeBps, term);
        coverageOf[lineId] = need;
        _budget[lineId] = Budget(uint128(epoch), limit);
    }

    /// Reverts inside the pool while the line still has debt. A line closed without a default hands its
    /// weekly budget back, so opening and closing in a loop cannot use up everyone else's share.
    function _release(uint256 lineId) internal returns (uint256 freed) {
        pool.closeLine(lineId);
        freed = coverageOf[lineId];
        coverageOf[lineId] = 0;
        lockedCoverage -= freed;
        Budget memory b = _budget[lineId];
        delete _budget[lineId];
        openedInEpoch[b.epoch] -= b.limit;
    }

    function onDefault(uint256 lineId, uint256 owed) external nonReentrant {
        if (msg.sender != address(pool)) revert OnlyPool();
        uint256 cover = coverageOf[lineId];
        if (owed > cover) revert NotEnoughCoverage(cover, owed);
        coverageOf[lineId] = 0;
        lockedCoverage -= cover;
        _afterDefault(lineId, owed, cover - owed);
        usdg.safeTransfer(address(pool), owed);
        emit DefaultCovered(lineId, owed);
    }

    /// Module bookkeeping after a default. Must not revert, or the pool could not close the loan.
    function _afterDefault(uint256 lineId, uint256 owed, uint256 leftover) internal virtual;
}
