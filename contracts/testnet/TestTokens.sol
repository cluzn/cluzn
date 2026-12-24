// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/ERC20.sol";

/// TESTNET ONLY. Free play money, never deploy these on mainnet.
contract TestUSDG is ERC20("Test USDG", "tUSDG") {
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function faucet() external {
        _mint(msg.sender, 1_000e6);
    }

    function mint(address to, uint256 amount) external {
        require(amount <= 1_000_000e6, "too much");
        _mint(to, amount);
    }
}

contract TestStock is ERC20("Test Stock", "tSTOCK") {
    function faucet() external {
        _mint(msg.sender, 10 ether);
    }
}

contract TestFeed {
    uint8 public constant decimals = 8;
    int256 public answer = 200e8;
    uint256 public updatedAt = block.timestamp;

    function set(int256 answer_) external {
        answer = answer_;
        updatedAt = block.timestamp;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}
