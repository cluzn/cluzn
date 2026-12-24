// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";
import {ERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/ERC20.sol";
import {ERC4626} from "@openzeppelin/contracts@5.4.0/token/ERC20/extensions/ERC4626.sol";

/// Lenders deposit USDG and receive clUSDG shares. Agents draw from lines that a backing module opened.
/// A line carries one loan at a time with a flat fee. Repaying and withdrawing can never be paused.
contract CluznPool is ERC4626, CluznAccess, ReentrancyGuard, ICluznPool {
    using SafeERC20 for IERC20;

    bytes32 public constant BACKER_ROLE = keccak256("BACKER_ROLE");
    uint256 public constant GRACE = 3 days;
    uint256 public constant PROFIT_UNLOCK = 3 days;
    uint256 public constant MIN_LINE = 1e6; // 1 USDG

    enum Status {
        None,
        Open, // no debt
        Drawn, // loan running
        Defaulted,
        Closed
    }

    struct Line {
        uint64 agentId;
        address backer;
        Status status;
        uint16 feeBps;
        uint32 term;
        uint64 openedAt;
        uint64 drawnAt;
        uint64 dueAt;
        uint128 limit;
        uint128 principal; // still owed
        uint128 fee; // still owed
        uint128 drawn; // size of the current loan
    }

    ICluznRegistry public immutable registry;
    ICluznScore public immutable score;
    address public router; // RevenueRouter

    uint16 public protocolFeeBps = 2_500; // share of each loan fee that goes to the router
    uint16 public maxUtilizationBps = 8_500;
    uint128 public maxLine = 500e6;
    uint256 public depositCap;

    uint256 public totalPrincipal;
    uint256 public protocolFees; // waiting for sweepFees
    uint256 public lineCount;
    uint256 private _lockedProfit;
    uint256 private _lockedAt;

    mapping(uint256 lineId => Line) private _lines;
    mapping(uint256 agentId => uint256[]) private _agentLines;

    event LineOpened(uint256 indexed lineId, uint256 indexed agentId, address indexed backer, uint256 limit, uint16 feeBps, uint32 term);
    event LineClosed(uint256 indexed lineId, uint256 indexed agentId);
    event Drawn(uint256 indexed lineId, uint256 indexed agentId, address to, uint256 amount, uint256 fee, uint256 dueAt);
    event Repaid(uint256 indexed lineId, uint256 indexed agentId, address indexed payer, uint256 amount, uint256 remaining);
    event LoanCleared(uint256 indexed lineId, uint256 indexed agentId, uint256 principal, bool onTime);
    event Defaulted(uint256 indexed lineId, uint256 indexed agentId, address indexed backer, uint256 owed);
    event FeesSwept(address indexed router, uint256 amount);
    event LimitsSet(uint16 protocolFeeBps, uint16 maxUtilizationBps, uint128 maxLine, uint256 depositCap);
    event RouterSet(address indexed router);

    error AgentNotAllowed();
    error NotAgentWallet();
    error WrongStatus(Status status);
    error OverLimit();
    error NotEnoughLiquidity();
    error NotDueYet(uint256 defaultableAt);
    error NotBacker();
    error BackerDidNotPay();

    constructor(address admin, address usdg_, address registry_, address score_, uint256 depositCap_)
        ERC20("Cluzn USDG Pool", "clUSDG")
        ERC4626(IERC20(usdg_))
        CluznAccess(admin)
    {
        if (usdg_ == address(0) || registry_ == address(0) || score_ == address(0)) revert ZeroAddress();
        registry = ICluznRegistry(registry_);
        score = ICluznScore(score_);
        depositCap = depositCap_;
    }

    // ---------------------------------------------------------------- lenders

    /// Extra share decimals make the first-depositor share-price attack unprofitable.
    function _decimalsOffset() internal pure override returns (uint8) {
        return 6;
    }

    /// Fees earned by lenders unlock over three days, so nobody can deposit just before a
    /// repayment and leave with other people's yield.
    function lockedProfit() public view returns (uint256) {
        uint256 passed = block.timestamp - _lockedAt;
        return passed >= PROFIT_UNLOCK ? 0 : _lockedProfit - Math.mulDiv(_lockedProfit, passed, PROFIT_UNLOCK);
    }

    function idle() public view returns (uint256) {
        uint256 bal = IERC20(asset()).balanceOf(address(this));
        return bal > protocolFees ? bal - protocolFees : 0;
    }

    function totalAssets() public view override returns (uint256) {
        uint256 gross = idle() + totalPrincipal;
        uint256 locked = lockedProfit();
        return gross > locked ? gross - locked : 0;
    }

    function maxDeposit(address) public view override returns (uint256) {
        uint256 assets = totalAssets();
        return paused() || assets >= depositCap ? 0 : depositCap - assets;
    }

    function maxMint(address receiver) public view override returns (uint256) {
        return _convertToShares(maxDeposit(receiver), Math.Rounding.Floor);
    }

    function maxWithdraw(address owner) public view override returns (uint256) {
        return Math.min(super.maxWithdraw(owner), idle());
    }

    function maxRedeem(address owner) public view override returns (uint256) {
        return Math.min(super.maxRedeem(owner), _convertToShares(idle(), Math.Rounding.Floor));
    }

    function _deposit(address caller, address receiver, uint256 assets, uint256 shares) internal override nonReentrant whenNotPaused {
        super._deposit(caller, receiver, assets, shares);
    }

    function _withdraw(address caller, address receiver, address owner, uint256 assets, uint256 shares) internal override nonReentrant {
        super._withdraw(caller, receiver, owner, assets, shares);
    }

    // ---------------------------------------------------------------- lines

    function openLine(uint256 agentId, uint128 limit, uint16 feeBps, uint32 term)
        external
        onlyRole(BACKER_ROLE)
        whenNotPaused
        returns (uint256 lineId)
    {
        if (!registry.canBorrow(agentId)) revert AgentNotAllowed();
        if (limit < MIN_LINE || limit > maxLine) revert OverLimit();
        lineId = ++lineCount;
        Line storage l = _lines[lineId];
        l.agentId = uint64(agentId);
        l.backer = msg.sender;
        l.status = Status.Open;
        l.feeBps = feeBps;
        l.term = term;
        l.openedAt = uint64(block.timestamp);
        l.limit = limit;
        _agentLines[agentId].push(lineId);
        emit LineOpened(lineId, agentId, msg.sender, limit, feeBps, term);
    }

    function closeLine(uint256 lineId) external {
        Line storage l = _lines[lineId];
        if (l.backer != msg.sender) revert NotBacker();
        if (l.status != Status.Open) revert WrongStatus(l.status);
        l.status = Status.Closed;
        emit LineClosed(lineId, l.agentId);
    }

    /// Only the agent's own wallet can draw, and the money only goes to that wallet.
    function draw(uint256 lineId, uint128 amount) external nonReentrant whenNotPaused {
        Line storage l = _lines[lineId];
        if (l.status != Status.Open) revert WrongStatus(l.status);
        if (registry.walletOf(l.agentId) != msg.sender) revert NotAgentWallet();
        if (!registry.canBorrow(l.agentId)) revert AgentNotAllowed();
        if (amount == 0 || amount > l.limit) revert OverLimit();
        uint256 free = idle();
        if (amount > free || totalPrincipal + amount > Math.mulDiv(free + totalPrincipal, maxUtilizationBps, BPS)) {
            revert NotEnoughLiquidity();
        }

        uint128 fee = uint128(Math.mulDiv(amount, l.feeBps, BPS, Math.Rounding.Ceil));
        l.status = Status.Drawn;
        l.drawnAt = uint64(block.timestamp);
        l.dueAt = uint64(block.timestamp + l.term);
        l.principal = amount;
        l.drawn = amount;
        l.fee = fee;
        totalPrincipal += amount;
        IERC20(asset()).safeTransfer(msg.sender, amount);
        emit Drawn(lineId, l.agentId, msg.sender, amount, fee, l.dueAt);
    }

    /// Anyone may repay for an agent. Paying more than the debt takes only the debt.
    function repay(uint256 lineId, uint256 amount) external nonReentrant returns (uint256 paid) {
        Line storage l = _lines[lineId];
        if (l.status != Status.Drawn) revert WrongStatus(l.status);
        uint256 owed = uint256(l.principal) + l.fee;
        paid = Math.min(amount, owed);
        if (paid == 0) revert BadValue();
        IERC20(asset()).safeTransferFrom(msg.sender, address(this), paid);

        uint256 toFee = Math.min(paid, l.fee);
        uint256 toPrincipal = paid - toFee;
        l.fee -= uint128(toFee);
        l.principal -= uint128(toPrincipal);
        totalPrincipal -= toPrincipal;
        _bookFee(toFee);
        emit Repaid(lineId, l.agentId, msg.sender, paid, owed - paid);

        if (paid == owed) {
            bool onTime = block.timestamp <= l.dueAt;
            l.status = Status.Open;
            score.recordRepayment(l.agentId, l.drawn, block.timestamp - l.drawnAt, onTime);
            emit LoanCleared(lineId, l.agentId, l.drawn, onTime);
        }
    }

    /// Anyone can call this once the loan is past its due date plus three days of grace.
    function markDefault(uint256 lineId) external nonReentrant {
        Line storage l = _lines[lineId];
        if (l.status != Status.Drawn) revert WrongStatus(l.status);
        uint256 at = uint256(l.dueAt) + GRACE;
        if (block.timestamp <= at) revert NotDueYet(at);

        uint256 principal = l.principal;
        uint256 fee = l.fee;
        uint256 owed = principal + fee;
        l.status = Status.Defaulted;
        l.principal = 0;
        l.fee = 0;

        IERC20 usdg = IERC20(asset());
        uint256 before = usdg.balanceOf(address(this));
        ICluznBacker(l.backer).onDefault(lineId, owed);
        if (usdg.balanceOf(address(this)) < before + owed) revert BackerDidNotPay();

        totalPrincipal -= principal;
        _bookFee(fee);
        score.recordDefault(l.agentId, owed);
        emit Defaulted(lineId, l.agentId, l.backer, owed);
    }

    function _bookFee(uint256 fee) private {
        if (fee == 0) return;
        uint256 cut = Math.mulDiv(fee, protocolFeeBps, BPS);
        protocolFees += cut;
        _lockedProfit = lockedProfit() + (fee - cut);
        _lockedAt = block.timestamp;
    }

    /// A separate call, so a problem with the router can never block a repayment.
    function sweepFees() external nonReentrant returns (uint256 amount) {
        if (router == address(0)) revert ZeroAddress();
        amount = protocolFees;
        protocolFees = 0;
        IERC20(asset()).safeTransfer(router, amount);
        emit FeesSwept(router, amount);
    }

    // ---------------------------------------------------------------- views

    function line(uint256 lineId) external view returns (Line memory) {
        return _lines[lineId];
    }

    function linesOf(uint256 agentId) external view returns (uint256[] memory) {
        return _agentLines[agentId];
    }

    function debtOf(uint256 lineId) external view returns (uint256) {
        return uint256(_lines[lineId].principal) + _lines[lineId].fee;
    }

    function utilizationBps() external view returns (uint256) {
        uint256 gross = idle() + totalPrincipal;
        return gross == 0 ? 0 : Math.mulDiv(totalPrincipal, BPS, gross);
    }

    // ---------------------------------------------------------------- admin

    function setRouter(address router_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (router_ == address(0)) revert ZeroAddress();
        router = router_;
        emit RouterSet(router_);
    }

    function setLimits(uint16 protocolFeeBps_, uint16 maxUtilizationBps_, uint128 maxLine_, uint256 depositCap_)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (protocolFeeBps_ > 5_000 || maxUtilizationBps_ > 9_500) revert BadValue();
        protocolFeeBps = protocolFeeBps_;
        maxUtilizationBps = maxUtilizationBps_;
        maxLine = maxLine_;
        depositCap = depositCap_;
        emit LimitsSet(protocolFeeBps_, maxUtilizationBps_, maxLine_, depositCap_);
    }
}
