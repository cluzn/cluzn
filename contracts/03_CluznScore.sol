// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// Repayment record. Only the pool writes here, and nothing can be edited afterwards.
contract CluznScore is CluznAccess, ICluznScore {
    bytes32 public constant POOL_ROLE = keccak256("POOL_ROLE");

    /// Smaller or shorter loans are still repaid normally, they just do not build a score.
    uint256 public constant MIN_PRINCIPAL = 1e6; // 1 USDG
    uint256 public constant MIN_HELD = 1 days;

    struct Record {
        uint32 repaid;
        uint32 late;
        uint32 defaults;
        uint32 streak;
        uint64 lastRepaidAt;
        uint128 volume; // principal repaid, 6 decimals
        uint128 defaulted; // amount that had to be covered, 6 decimals
    }

    mapping(uint256 agentId => Record) private _records;

    event RepaymentRecorded(uint256 indexed agentId, uint256 principal, bool onTime, bool counted, uint256 score);
    event DefaultRecorded(uint256 indexed agentId, uint256 owed, uint256 score);

    constructor(address admin) CluznAccess(admin) {}

    function recordRepayment(uint256 agentId, uint256 principal, uint256 heldFor, bool onTime) external onlyRole(POOL_ROLE) {
        Record storage r = _records[agentId];
        r.lastRepaidAt = uint64(block.timestamp);
        bool counted = principal >= MIN_PRINCIPAL && heldFor >= MIN_HELD;
        if (!onTime) {
            r.late += 1;
            r.streak = 0;
        } else if (counted) {
            r.streak += 1;
        }
        if (counted) {
            r.repaid += 1;
            r.volume += uint128(principal);
        }
        emit RepaymentRecorded(agentId, principal, onTime, counted, scoreOf(agentId));
    }

    function recordDefault(uint256 agentId, uint256 owed) external onlyRole(POOL_ROLE) {
        Record storage r = _records[agentId];
        r.defaults += 1;
        r.streak = 0;
        r.defaulted += uint128(owed);
        emit DefaultRecorded(agentId, owed, scoreOf(agentId));
    }

    function record(uint256 agentId) external view returns (Record memory) {
        return _records[agentId];
    }

    function repaidLoans(uint256 agentId) external view returns (uint256) {
        return _records[agentId].repaid;
    }

    function defaults(uint256 agentId) external view returns (uint256) {
        return _records[agentId].defaults;
    }

    /// 0 to 1000: up to 400 for loans repaid, 300 for dollars repaid, 300 for the current streak,
    /// minus 25 for each late loan, then halved for every default.
    function scoreOf(uint256 agentId) public view returns (uint256 s) {
        Record storage r = _records[agentId];
        s = Math.min(uint256(r.repaid) * 20, 400) + Math.min(uint256(r.volume) / 1e6, 300) + Math.min(uint256(r.streak) * 30, 300);
        uint256 penalty = uint256(r.late) * 25;
        s = s > penalty ? s - penalty : 0;
        s >>= Math.min(r.defaults, 10);
    }
}
