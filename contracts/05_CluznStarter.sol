// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// Small first lines paid for by the treasury, so a new agent can start building a record.
contract CluznStarter is CluznBacker {
    bytes32 public constant SPONSOR_ROLE = keccak256("SPONSOR_ROLE");

    ICluznScore public immutable score;
    uint128 public maxStarter = 10e6;
    mapping(uint256 agentId => uint256 lineId) public activeLine;
    mapping(uint256 lineId => uint256 agentId) public agentOfLine;

    event StarterGranted(uint256 indexed lineId, uint256 indexed agentId, uint256 limit);
    event StarterRevoked(uint256 indexed lineId, uint256 indexed agentId);
    event MaxStarterSet(uint128 maxStarter);

    error AlreadyActive();
    error HasDefaulted();

    constructor(address admin, address usdg_, address pool_, address registry_, address score_, uint256 epochLimit_)
        CluznBacker(admin, usdg_, pool_, registry_, epochLimit_)
    {
        if (score_ == address(0)) revert ZeroAddress();
        score = ICluznScore(score_);
    }

    /// Granted one by one after review, because anyone can register any number of agents.
    function grant(uint256 agentId, uint128 limit) external nonReentrant whenNotPaused onlyRole(SPONSOR_ROLE) returns (uint256 lineId) {
        if (limit > maxStarter) revert BadValue();
        if (activeLine[agentId] != 0) revert AlreadyActive();
        if (score.defaults(agentId) != 0) revert HasDefaulted();
        lineId = _open(agentId, limit);
        activeLine[agentId] = lineId;
        agentOfLine[lineId] = agentId;
        emit StarterGranted(lineId, agentId, limit);
    }

    function revoke(uint256 lineId) external nonReentrant onlyRole(SPONSOR_ROLE) {
        uint256 agentId = agentOfLine[lineId];
        _release(lineId);
        delete activeLine[agentId];
        emit StarterRevoked(lineId, agentId);
    }

    function setMaxStarter(uint128 maxStarter_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        maxStarter = maxStarter_;
        emit MaxStarterSet(maxStarter_);
    }

    function _afterDefault(uint256 lineId, uint256, uint256) internal override {
        delete activeLine[agentOfLine[lineId]];
    }
}
