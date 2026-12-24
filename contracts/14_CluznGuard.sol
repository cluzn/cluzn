// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts@5.4.0/access/AccessControl.sol";

interface IPausableTarget {
    function pause() external;
}

/// One button that pauses every Cluzn contract. It can only stop, never start and never move money.
contract CluznGuard is AccessControl {
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");
    address[] private _targets;

    event TargetsSet(address[] targets);
    event Paused(address indexed target, address indexed by, bool ok);

    constructor(address admin, address guardian) {
        require(admin != address(0) && guardian != address(0), "zero address");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(GUARDIAN_ROLE, guardian);
    }

    function setTargets(address[] calldata targets_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(targets_.length <= 30, "too many");
        _targets = targets_;
        emit TargetsSet(targets_);
    }

    function targets() external view returns (address[] memory) {
        return _targets;
    }

    /// Keeps going when one target is already paused or fails.
    function pauseAll() external onlyRole(GUARDIAN_ROLE) {
        for (uint256 i; i < _targets.length; ++i) {
            _pause(_targets[i]);
        }
    }

    function pauseOne(address target) external onlyRole(GUARDIAN_ROLE) {
        _pause(target);
    }

    function _pause(address target) private {
        bool ok;
        if (target.code.length != 0) {
            try IPausableTarget(target).pause() {
                ok = true;
            } catch {}
        }
        emit Paused(target, msg.sender, ok);
    }
}
