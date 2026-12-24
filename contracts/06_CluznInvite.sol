// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// A sponsor vouches for an agent with their own USDG. They get it all back when the line closes
/// without debt, and lose what is owed if the agent defaults.
contract CluznInvite is CluznBacker {
    using SafeERC20 for IERC20;

    mapping(uint256 lineId => address) public sponsorOf;
    mapping(address sponsor => uint256) public refundOf;
    uint256 public totalRefunds;

    event Invited(uint256 indexed lineId, uint256 indexed agentId, address indexed sponsor, uint256 limit, uint256 bond);
    event InviteClosed(uint256 indexed lineId, address indexed sponsor, uint256 returned);
    event RefundClaimed(address indexed sponsor, uint256 amount);

    constructor(address admin, address usdg_, address pool_, address registry_, uint256 epochLimit_)
        CluznBacker(admin, usdg_, pool_, registry_, epochLimit_)
    {}

    function _reserved() internal view override returns (uint256) {
        return totalRefunds;
    }

    /// `maxBond` protects the sponsor if the fee changes between reading and sending.
    function invite(uint256 agentId, uint128 limit, uint256 maxBond) external nonReentrant whenNotPaused returns (uint256 lineId) {
        uint256 bond = coverageFor(limit);
        if (bond > maxBond) revert BadValue();
        usdg.safeTransferFrom(msg.sender, address(this), bond);
        lineId = _open(agentId, limit);
        sponsorOf[lineId] = msg.sender;
        emit Invited(lineId, agentId, msg.sender, limit, bond);
    }

    function close(uint256 lineId) external nonReentrant {
        if (sponsorOf[lineId] != msg.sender) revert NotYours();
        uint256 bond = _release(lineId);
        delete sponsorOf[lineId];
        usdg.safeTransfer(msg.sender, bond);
        emit InviteClosed(lineId, msg.sender, bond);
    }

    function claimRefund() external nonReentrant {
        uint256 amount = refundOf[msg.sender];
        if (amount == 0) revert BadValue();
        refundOf[msg.sender] = 0;
        totalRefunds -= amount;
        usdg.safeTransfer(msg.sender, amount);
        emit RefundClaimed(msg.sender, amount);
    }

    function _afterDefault(uint256 lineId, uint256, uint256 leftover) internal override {
        address sponsor = sponsorOf[lineId];
        delete sponsorOf[lineId];
        refundOf[sponsor] += leftover;
        totalRefunds += leftover;
    }
}
