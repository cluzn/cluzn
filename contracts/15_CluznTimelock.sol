// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {TimelockController} from "@openzeppelin/contracts@5.4.0/governance/TimelockController.sol";

/// Becomes the admin of every contract after launch. Each change waits 48 hours in public first.
contract CluznTimelock is TimelockController {
    constructor(uint256 minDelay, address[] memory proposers, address[] memory executors)
        TimelockController(minDelay, proposers, executors, address(0))
    {}
}
