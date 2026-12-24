// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// Lock CLZN as a seat and get a larger line. On a default half the seat is burnt and half goes to the treasury.
contract CluznSeats is CluznBacker {
    using SafeERC20 for IERC20;

    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    IERC20 public immutable clzn;
    ICluznScore public immutable score;
    address public treasury;

    uint256 public seatSize; // CLZN per seat
    uint128 public seatLine = 25e6; // USDG line per seat
    uint256 public minRepaid = 3;

    struct Seat {
        uint256 agentId;
        address staker;
        uint256 amount;
    }

    mapping(uint256 lineId => Seat) public seats;
    mapping(uint256 agentId => uint256 lineId) public activeSeat;

    event SeatOpened(uint256 indexed lineId, uint256 indexed agentId, address indexed staker, uint256 clzn, uint256 limit);
    event SeatClosed(uint256 indexed lineId, address indexed staker, uint256 clzn);
    event SeatLost(uint256 indexed lineId, uint256 burnt, uint256 toTreasury);
    event SeatSet(uint256 seatSize, uint128 seatLine, uint256 minRepaid, address treasury);

    error AlreadySeated();
    error NeedsMoreHistory();

    constructor(
        address admin,
        address usdg_,
        address pool_,
        address registry_,
        address score_,
        address clzn_,
        address treasury_,
        uint256 seatSize_,
        uint256 epochLimit_
    ) CluznBacker(admin, usdg_, pool_, registry_, epochLimit_) {
        if (score_ == address(0) || clzn_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (seatSize_ == 0) revert BadValue();
        score = ICluznScore(score_);
        clzn = IERC20(clzn_);
        treasury = treasury_;
        seatSize = seatSize_;
    }

    function openSeat(uint256 agentId, uint256 maxClzn) external nonReentrant whenNotPaused returns (uint256 lineId) {
        if (!registry.controls(msg.sender, agentId)) revert NotYours();
        if (activeSeat[agentId] != 0) revert AlreadySeated();
        if (score.repaidLoans(agentId) < minRepaid || score.defaults(agentId) != 0) revert NeedsMoreHistory();
        uint256 amount = seatSize;
        if (amount > maxClzn) revert BadValue();
        clzn.safeTransferFrom(msg.sender, address(this), amount);
        lineId = _open(agentId, seatLine);
        seats[lineId] = Seat(agentId, msg.sender, amount);
        activeSeat[agentId] = lineId;
        emit SeatOpened(lineId, agentId, msg.sender, amount, seatLine);
    }

    function closeSeat(uint256 lineId) external nonReentrant {
        Seat memory s = seats[lineId];
        if (s.staker != msg.sender) revert NotYours();
        _release(lineId);
        delete seats[lineId];
        delete activeSeat[s.agentId];
        clzn.safeTransfer(s.staker, s.amount);
        emit SeatClosed(lineId, s.staker, s.amount);
    }

    /// Keep seatSize worth several times seatLine, or defaulting on purpose becomes profitable.
    function setSeat(uint256 seatSize_, uint128 seatLine_, uint256 minRepaid_, address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (treasury_ == address(0)) revert ZeroAddress();
        if (seatSize_ == 0 || seatLine_ == 0) revert BadValue();
        seatSize = seatSize_;
        seatLine = seatLine_;
        minRepaid = minRepaid_;
        treasury = treasury_;
        emit SeatSet(seatSize_, seatLine_, minRepaid_, treasury_);
    }

    function _afterDefault(uint256 lineId, uint256, uint256) internal override {
        Seat memory s = seats[lineId];
        delete seats[lineId];
        delete activeSeat[s.agentId];
        uint256 burnt = s.amount / 2;
        clzn.safeTransfer(DEAD, burnt);
        clzn.safeTransfer(treasury, s.amount - burnt);
        emit SeatLost(lineId, burnt, s.amount - burnt);
    }
}
