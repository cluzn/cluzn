// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts@5.4.0/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts@5.4.0/token/ERC20/extensions/ERC20Permit.sol";

/// CLZN: fixed supply of one billion, no owner, no mint, no tax, no pause, no blacklist.
contract CluznToken is ERC20, ERC20Burnable, ERC20Permit {
    constructor(address receiver) ERC20("Cluzn", "CLZN") ERC20Permit("Cluzn") {
        _mint(receiver, 1_000_000_000 ether);
    }
}
