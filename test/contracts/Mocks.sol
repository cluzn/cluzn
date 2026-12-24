// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;
import {IERC20} from "@openzeppelin/contracts@5.4.0/token/ERC20/IERC20.sol";
contract MockSwap { IERC20 a; IERC20 b; constructor(IERC20 x,IERC20 y){a=x;b=y;}
 function swap(uint256 i,uint256 o) external {a.transferFrom(msg.sender,address(this),i);b.transfer(msg.sender,o);} }
interface IPool{function openLine(uint256,uint128,uint16,uint32) external returns(uint256);}
contract DeadbeatBacker { function open(IPool p,uint256 id) external returns(uint256){return p.openLine(id,5e6,200,30 days);} function onDefault(uint256,uint256) external {} }
