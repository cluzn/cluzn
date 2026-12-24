// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// Prepaid GPU time. The price is locked when you buy, the USDG stays in escrow here, and only
/// minutes that were really used become revenue. Unused minutes can be refunded.
contract CluznCompute is CluznAccess, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant PRICE_ROLE = keccak256("PRICE_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    uint256 public constant SETTLE_WINDOW = 1 days;
    uint256 public constant MAX_STEP_BPS = 2_500; // one price update can move at most 25%
    uint256 public constant PRICE_COOLDOWN = 1 hours; // and only once per hour

    struct Gpu {
        string name;
        uint128 pricePerHour; // USDG, 6 decimals
        uint64 updatedAt;
        bool enabled;
    }

    struct Order {
        address buyer;
        uint32 gpuId;
        uint64 expiresAt;
        bool closed;
        uint32 minutesTotal;
        uint32 minutesUsed;
        uint32 minutesInJobs;
        uint128 paid;
        uint128 released;
    }

    enum JobStatus {
        None,
        Requested,
        Running,
        Settled,
        Cancelled
    }

    struct Job {
        uint256 orderId;
        uint32 minutesHeld;
        uint32 minutesUsed;
        uint64 requestedAt;
        uint64 startedAt;
        JobStatus status;
        bytes32 specHash; // hash of the image, SSH key and options stored off chain
    }

    IERC20 public immutable usdg;
    address public router;
    uint256 public priceMaxAge = 1 days;
    uint16 public refundFeeBps = 200;
    uint256 public escrow;
    uint256 public revenue;

    uint32 public gpuCount;
    uint256 public orderCount;
    uint256 public jobCount;
    mapping(uint256 gpuId => Gpu) public gpus;
    mapping(uint256 gpuId => uint64) public lastPriceChange;
    mapping(uint256 termDays => uint16) public termPremiumBps;
    mapping(uint256 termDays => bool) public termAllowed;
    mapping(uint256 orderId => Order) private _orders;
    mapping(uint256 jobId => Job) private _jobs;
    mapping(address buyer => uint256[]) private _ordersOf;
    mapping(uint256 orderId => uint256[]) private _jobsOf;

    event GpuSet(uint256 indexed gpuId, string name, uint256 pricePerHour, bool enabled);
    event TermSet(uint256 termDays, bool allowed, uint16 premiumBps);
    event Bought(uint256 indexed orderId, address indexed buyer, uint256 indexed gpuId, uint256 minutes_, uint256 paid, uint256 expiresAt);
    event JobRequested(uint256 indexed jobId, uint256 indexed orderId, uint256 minutes_, bytes32 specHash);
    event JobStarted(uint256 indexed jobId, uint256 indexed orderId);
    event JobSettled(uint256 indexed jobId, uint256 indexed orderId, uint256 minutesUsed, uint256 earned);
    event JobCancelled(uint256 indexed jobId, uint256 indexed orderId);
    event Refunded(uint256 indexed orderId, address indexed buyer, uint256 amount, uint256 fee);
    event RevenueSwept(address indexed router, uint256 amount);
    event SettingsSet(address router, uint256 priceMaxAge, uint16 refundFeeBps);

    error NotBuyer();
    error GpuUnavailable();
    error PriceTooOld();
    error PriceMoved(uint256 cost);
    error StepTooLarge();
    error PriceCooldown();
    error OrderClosed();
    error OrderExpired();
    error NotEnoughMinutes();
    error WrongJobStatus();
    error StillRunning();

    constructor(address admin, address usdg_, address router_) CluznAccess(admin) {
        if (usdg_ == address(0) || router_ == address(0)) revert ZeroAddress();
        usdg = IERC20(usdg_);
        router = router_;
        _setTerm(30, true, 0);
        _setTerm(90, true, 300);
        _setTerm(180, true, 600);
    }

    // ---------------------------------------------------------------- catalogue

    function addGpu(string calldata name, uint128 pricePerHour) external onlyRole(DEFAULT_ADMIN_ROLE) returns (uint256 gpuId) {
        if (bytes(name).length == 0 || bytes(name).length > 32 || pricePerHour == 0) revert BadValue();
        gpuId = ++gpuCount;
        gpus[gpuId] = Gpu(name, pricePerHour, uint64(block.timestamp), true);
        emit GpuSet(gpuId, name, pricePerHour, true);
    }

    function setPrice(uint256 gpuId, uint128 pricePerHour, bool enabled) external onlyRole(PRICE_ROLE) {
        Gpu storage g = gpus[gpuId];
        uint256 old = g.pricePerHour;
        if (old == 0) revert GpuUnavailable();
        uint256 diff = pricePerHour > old ? pricePerHour - old : old - pricePerHour;
        if (pricePerHour == 0 || diff * BPS > old * MAX_STEP_BPS) revert StepTooLarge();
        if (diff != 0 && block.timestamp < uint256(lastPriceChange[gpuId]) + PRICE_COOLDOWN) revert PriceCooldown();
        if (diff != 0) lastPriceChange[gpuId] = uint64(block.timestamp);
        g.pricePerHour = pricePerHour;
        g.updatedAt = uint64(block.timestamp);
        g.enabled = enabled;
        emit GpuSet(gpuId, g.name, pricePerHour, enabled);
    }

    function quote(uint256 gpuId, uint32 minutes_, uint256 termDays) public view returns (uint256 cost) {
        Gpu storage g = gpus[gpuId];
        if (!g.enabled || !termAllowed[termDays]) revert GpuUnavailable();
        if (block.timestamp - g.updatedAt > priceMaxAge) revert PriceTooOld();
        cost = Math.mulDiv(uint256(g.pricePerHour) * minutes_, BPS + termPremiumBps[termDays], 60 * BPS, Math.Rounding.Ceil);
    }

    // ---------------------------------------------------------------- buyers

    function buy(uint256 gpuId, uint32 minutes_, uint256 termDays, uint256 maxCost) external nonReentrant whenNotPaused returns (uint256 orderId) {
        if (minutes_ < 60) revert BadValue();
        uint256 cost = quote(gpuId, minutes_, termDays);
        if (cost > maxCost) revert PriceMoved(cost);
        if (cost > type(uint128).max) revert BadValue();
        orderId = ++orderCount;
        Order storage o = _orders[orderId];
        o.buyer = msg.sender;
        o.gpuId = uint32(gpuId);
        o.expiresAt = uint64(block.timestamp + termDays * 1 days);
        o.minutesTotal = minutes_;
        o.paid = uint128(cost);
        _ordersOf[msg.sender].push(orderId);
        escrow += cost;
        usdg.safeTransferFrom(msg.sender, address(this), cost);
        emit Bought(orderId, msg.sender, gpuId, minutes_, cost, o.expiresAt);
    }

    function requestJob(uint256 orderId, uint32 minutes_, bytes32 specHash) external whenNotPaused returns (uint256 jobId) {
        Order storage o = _orders[orderId];
        if (o.buyer != msg.sender) revert NotBuyer();
        if (o.closed) revert OrderClosed();
        if (block.timestamp >= o.expiresAt) revert OrderExpired();
        if (minutes_ == 0 || minutes_ > o.minutesTotal - o.minutesUsed - o.minutesInJobs) revert NotEnoughMinutes();
        o.minutesInJobs += minutes_;
        jobId = ++jobCount;
        _jobs[jobId] = Job(orderId, minutes_, 0, uint64(block.timestamp), 0, JobStatus.Requested, specHash);
        _jobsOf[orderId].push(jobId);
        emit JobRequested(jobId, orderId, minutes_, specHash);
    }

    /// Before the machine starts the buyer can always cancel. After that, only when the operator
    /// missed the settle window, and then every minute comes back.
    function cancelJob(uint256 jobId) external {
        Job storage j = _jobs[jobId];
        Order storage o = _orders[j.orderId];
        if (o.buyer != msg.sender) revert NotBuyer();
        if (j.status == JobStatus.Running) {
            if (block.timestamp <= uint256(j.startedAt) + uint256(j.minutesHeld) * 60 + SETTLE_WINDOW) revert StillRunning();
        } else if (j.status != JobStatus.Requested) {
            revert WrongJobStatus();
        }
        j.status = JobStatus.Cancelled;
        o.minutesInJobs -= j.minutesHeld;
        emit JobCancelled(jobId, j.orderId);
    }

    /// The buyer any time, or anyone after expiry. The money always goes to the buyer.
    function refund(uint256 orderId) external nonReentrant {
        Order storage o = _orders[orderId];
        if (o.buyer == address(0) || (msg.sender != o.buyer && block.timestamp < o.expiresAt)) revert NotBuyer();
        if (o.closed) revert OrderClosed();
        if (o.minutesInJobs != 0) revert StillRunning();
        uint256 left = o.paid - o.released;
        uint256 fee = Math.mulDiv(left, refundFeeBps, BPS);
        o.closed = true;
        o.released = o.paid;
        escrow -= left;
        revenue += fee;
        usdg.safeTransfer(o.buyer, left - fee);
        emit Refunded(orderId, o.buyer, left - fee, fee);
    }

    // ---------------------------------------------------------------- operator

    function startJob(uint256 jobId) external onlyRole(OPERATOR_ROLE) {
        Job storage j = _jobs[jobId];
        if (j.status != JobStatus.Requested) revert WrongJobStatus();
        j.status = JobStatus.Running;
        j.startedAt = uint64(block.timestamp);
        emit JobStarted(jobId, j.orderId);
    }

    /// Can never charge more than the minutes held, or more than the time that really passed.
    function settleJob(uint256 jobId, uint32 minutesUsed) external onlyRole(OPERATOR_ROLE) {
        Job storage j = _jobs[jobId];
        if (j.status != JobStatus.Running) revert WrongJobStatus();
        uint256 passed = (block.timestamp - j.startedAt + 59) / 60;
        if (minutesUsed > j.minutesHeld || minutesUsed > passed) revert BadValue();
        Order storage o = _orders[j.orderId];
        j.status = JobStatus.Settled;
        j.minutesUsed = minutesUsed;
        o.minutesInJobs -= j.minutesHeld;
        o.minutesUsed += minutesUsed;
        uint256 total = Math.mulDiv(o.paid, o.minutesUsed, o.minutesTotal);
        uint256 earned = total - o.released;
        o.released = uint128(total);
        escrow -= earned;
        revenue += earned;
        emit JobSettled(jobId, j.orderId, minutesUsed, earned);
    }

    function sweepRevenue() external nonReentrant returns (uint256 amount) {
        amount = revenue;
        revenue = 0;
        usdg.safeTransfer(router, amount);
        emit RevenueSwept(router, amount);
    }

    // ---------------------------------------------------------------- admin and views

    function setTerm(uint256 termDays, bool allowed, uint16 premiumBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setTerm(termDays, allowed, premiumBps);
    }

    function _setTerm(uint256 termDays, bool allowed, uint16 premiumBps) private {
        if (termDays == 0 || termDays > 365 || premiumBps > 2_000) revert BadValue();
        termAllowed[termDays] = allowed;
        termPremiumBps[termDays] = premiumBps;
        emit TermSet(termDays, allowed, premiumBps);
    }

    function setSettings(address router_, uint256 priceMaxAge_, uint16 refundFeeBps_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (router_ == address(0)) revert ZeroAddress();
        if (priceMaxAge_ < 1 hours || priceMaxAge_ > 7 days || refundFeeBps_ > 500) revert BadValue();
        router = router_;
        priceMaxAge = priceMaxAge_;
        refundFeeBps = refundFeeBps_;
        emit SettingsSet(router_, priceMaxAge_, refundFeeBps_);
    }

    function order(uint256 orderId) external view returns (Order memory) {
        return _orders[orderId];
    }

    function job(uint256 jobId) external view returns (Job memory) {
        return _jobs[jobId];
    }

    function ordersOf(address buyer) external view returns (uint256[] memory) {
        return _ordersOf[buyer];
    }

    function jobsOf(uint256 orderId) external view returns (uint256[] memory) {
        return _jobsOf[orderId];
    }
}
