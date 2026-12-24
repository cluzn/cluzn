// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";
import "./08_CluznPriceBook.sol";

/// Lock an accepted token (for example a stock token) and open a line worth part of its value.
/// On a default the treasury takes what was owed plus 15%, and the rest goes back to the depositor.
contract CluznCollateral is CluznBacker {
    using SafeERC20 for IERC20;

    uint256 public constant PENALTY_BPS = 1_500;

    struct Asset {
        bool enabled;
        uint16 ltvBps;
        uint128 maxCovered; // most USDG coverage this token may back at once
        uint128 covered;
    }

    struct Position {
        address depositor;
        address token;
        uint256 amount;
        uint256 owedAtDefault; // above zero: waiting for settle()
        uint256 covered;
    }

    CluznPriceBook public immutable priceBook;
    address public treasury;
    mapping(address token => Asset) public assets;
    mapping(uint256 lineId => Position) public positions;

    event AssetSet(address indexed token, bool enabled, uint16 ltvBps, uint128 maxCovered);
    event TreasurySet(address indexed treasury);
    event PositionOpened(uint256 indexed lineId, uint256 indexed agentId, address indexed depositor, address token, uint256 amount, uint256 limit);
    event PositionClosed(uint256 indexed lineId, address indexed depositor, uint256 amount);
    event PositionDefaulted(uint256 indexed lineId, uint256 owed);
    event PositionSettled(uint256 indexed lineId, uint256 seized, uint256 returned);

    error AssetNotAccepted();
    error TokenCapReached();
    error LoanToValueTooHigh(uint256 maxCoverage);
    error NothingToSettle();

    constructor(address admin, address usdg_, address pool_, address registry_, address priceBook_, address treasury_, uint256 epochLimit_)
        CluznBacker(admin, usdg_, pool_, registry_, epochLimit_)
    {
        if (priceBook_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        priceBook = CluznPriceBook(priceBook_);
        treasury = treasury_;
    }

    function setAsset(address token, bool enabled, uint16 ltvBps, uint128 maxCovered) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (token == address(0) || token == address(usdg)) revert BadValue();
        if (ltvBps > 5_000) revert BadValue();
        Asset storage a = assets[token];
        a.enabled = enabled;
        a.ltvBps = ltvBps;
        a.maxCovered = maxCovered;
        emit AssetSet(token, enabled, ltvBps, maxCovered);
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    /// Largest line that `amount` of `token` can back right now.
    function quote(address token, uint256 amount) external view returns (uint256 limit) {
        Asset memory a = assets[token];
        if (!a.enabled) return 0;
        uint256 coverage = Math.mulDiv(priceBook.valueOf(token, amount), a.ltvBps, BPS);
        return Math.mulDiv(coverage, BPS, BPS + feeBps);
    }

    function open(uint256 agentId, address token, uint256 amount, uint128 limit) external nonReentrant whenNotPaused returns (uint256 lineId) {
        if (!registry.controls(msg.sender, agentId)) revert NotYours();
        Asset storage a = assets[token];
        if (!a.enabled) revert AssetNotAccepted();

        uint256 before = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 got = IERC20(token).balanceOf(address(this)) - before;

        uint256 need = coverageFor(limit);
        uint256 maxCoverage = Math.mulDiv(priceBook.valueOf(token, got), a.ltvBps, BPS);
        if (need > maxCoverage) revert LoanToValueTooHigh(maxCoverage);
        if (a.covered + need > a.maxCovered) revert TokenCapReached();
        a.covered += uint128(need);

        lineId = _open(agentId, limit);
        positions[lineId] = Position(msg.sender, token, got, 0, need);
        emit PositionOpened(lineId, agentId, msg.sender, token, got, limit);
    }

    function close(uint256 lineId) external nonReentrant {
        Position memory p = positions[lineId];
        if (p.depositor != msg.sender) revert NotYours();
        _release(lineId);
        delete positions[lineId];
        assets[p.token].covered -= uint128(p.covered);
        IERC20(p.token).safeTransfer(p.depositor, p.amount);
        emit PositionClosed(lineId, p.depositor, p.amount);
    }

    /// The price is not read during the default itself, so a broken feed can never trap lenders' money.
    function _afterDefault(uint256 lineId, uint256 owed, uint256) internal override {
        Position storage p = positions[lineId];
        p.owedAtDefault = owed;
        assets[p.token].covered -= uint128(p.covered);
        emit PositionDefaulted(lineId, owed);
    }

    /// Anyone can finish a defaulted position as soon as the price feed is healthy.
    function settle(uint256 lineId) external nonReentrant {
        Position memory p = positions[lineId];
        if (p.owedAtDefault == 0) revert NothingToSettle();
        uint256 claim = Math.mulDiv(p.owedAtDefault, BPS + PENALTY_BPS, BPS, Math.Rounding.Ceil);
        uint256 seized = Math.min(p.amount, priceBook.amountFor(p.token, claim));
        delete positions[lineId];
        IERC20(p.token).safeTransfer(treasury, seized);
        if (p.amount > seized) IERC20(p.token).safeTransfer(p.depositor, p.amount - seized);
        emit PositionSettled(lineId, seized, p.amount - seized);
    }
}
