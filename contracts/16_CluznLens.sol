// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./02_CluznRegistry.sol";
import "./03_CluznScore.sol";
import "./04_CluznPool.sol";
import "./10_CluznCompute.sol";
import "./11_CluznStaking.sol";

/// Read only. One call gives the website everything a screen needs.
contract CluznLens {
    CluznRegistry public immutable registry;
    CluznScore public immutable score;
    CluznPool public immutable pool;
    CluznCompute public immutable compute;
    CluznStaking public immutable staking;

    struct PoolView {
        uint256 totalAssets;
        uint256 idle;
        uint256 totalPrincipal;
        uint256 utilizationBps;
        uint256 lockedProfit;
        uint256 protocolFees;
        uint256 depositCap;
        uint256 sharePrice; // USDG for one clUSDG, 6 decimals
        uint256 lineCount;
        uint256 agentCount;
        bool paused;
    }

    struct AgentView {
        uint256 id;
        CluznRegistry.Agent agent;
        CluznScore.Record record;
        uint256 score;
        uint256 totalLines;
        uint256[] lineIds; // the newest 20 at most, oldest first
        CluznPool.Line[] lines;
    }

    struct AccountView {
        uint256 agentId;
        uint256 poolShares;
        uint256 poolAssets;
        uint256 withdrawable;
        uint256 staked;
        uint256 stakingRewards;
        uint256[] orderIds;
    }

    constructor(address registry_, address score_, address pool_, address compute_, address staking_) {
        registry = CluznRegistry(registry_);
        score = CluznScore(score_);
        pool = CluznPool(pool_);
        compute = CluznCompute(compute_);
        staking = CluznStaking(staking_);
    }

    function poolView() external view returns (PoolView memory v) {
        v.totalAssets = pool.totalAssets();
        v.idle = pool.idle();
        v.totalPrincipal = pool.totalPrincipal();
        v.utilizationBps = pool.utilizationBps();
        v.lockedProfit = pool.lockedProfit();
        v.protocolFees = pool.protocolFees();
        v.depositCap = pool.depositCap();
        v.sharePrice = pool.convertToAssets(10 ** pool.decimals());
        v.lineCount = pool.lineCount();
        v.agentCount = registry.agentCount();
        v.paused = pool.paused();
    }

    function agentView(uint256 id) public view returns (AgentView memory v) {
        v.id = id;
        v.agent = registry.agent(id);
        v.record = score.record(id);
        v.score = score.scoreOf(id);
        uint256[] memory all = pool.linesOf(id);
        v.totalLines = all.length;
        uint256 n = all.length > 20 ? 20 : all.length;
        v.lineIds = new uint256[](n);
        v.lines = new CluznPool.Line[](n);
        for (uint256 i; i < n; ++i) {
            v.lineIds[i] = all[all.length - n + i];
            v.lines[i] = pool.line(v.lineIds[i]);
        }
    }

    function agentPage(uint256 from, uint256 count) external view returns (AgentView[] memory page) {
        uint256 total = registry.agentCount();
        if (from == 0 || from > total || count == 0) return page;
        if (count > 50) count = 50;
        uint256 n = total - from + 1 < count ? total - from + 1 : count;
        page = new AgentView[](n);
        for (uint256 i; i < n; ++i) {
            page[i] = agentView(from + i);
        }
    }

    function accountView(address user) external view returns (AccountView memory v) {
        v.agentId = registry.agentByWallet(user);
        v.poolShares = pool.balanceOf(user);
        v.poolAssets = pool.convertToAssets(v.poolShares);
        v.withdrawable = pool.maxWithdraw(user);
        v.staked = staking.balanceOf(user);
        v.stakingRewards = staking.earned(user);
        v.orderIds = compute.ordersOf(user);
    }

    function gpuList() external view returns (CluznCompute.Gpu[] memory list) {
        uint256 n = compute.gpuCount();
        list = new CluznCompute.Gpu[](n);
        for (uint256 i; i < n; ++i) {
            (list[i].name, list[i].pricePerHour, list[i].updatedAt, list[i].enabled) = compute.gpus(i + 1);
        }
    }
}
