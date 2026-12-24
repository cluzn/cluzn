// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";
import {IERC20Metadata} from "@openzeppelin/contracts@5.4.0/token/ERC20/extensions/IERC20Metadata.sol";

interface IAggregatorV3 {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256 answer, uint256 startedAt, uint256 updatedAt, uint80);
}

/// The only door for prices. Reverts on anything old, zero or outside the allowed range.
contract CluznPriceBook is CluznAccess {
    struct Feed {
        IAggregatorV3 feed;
        uint32 maxAge;
        uint8 tokenDecimals;
        uint8 feedDecimals;
        uint128 minPrice; // in feed decimals
        uint128 maxPrice;
    }

    mapping(address token => Feed) public feeds;
    IAggregatorV3 public sequencerFeed; // optional L2 uptime feed
    uint256 public constant SEQUENCER_GRACE = 1 hours;

    event FeedSet(address indexed token, address indexed feed, uint32 maxAge, uint128 minPrice, uint128 maxPrice);
    event SequencerFeedSet(address indexed feed);

    error NoFeed();
    error StalePrice();
    error PriceOutOfRange();
    error SequencerDown();

    constructor(address admin) CluznAccess(admin) {}

    function setFeed(address token, address feed, uint32 maxAge, uint128 minPrice, uint128 maxPrice) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (token == address(0)) revert ZeroAddress();
        if (feed == address(0)) {
            delete feeds[token];
        } else {
            if (maxAge == 0 || minPrice == 0 || maxPrice <= minPrice) revert BadValue();
            feeds[token] = Feed(IAggregatorV3(feed), maxAge, IERC20Metadata(token).decimals(), IAggregatorV3(feed).decimals(), minPrice, maxPrice);
        }
        emit FeedSet(token, feed, maxAge, minPrice, maxPrice);
    }

    function setSequencerFeed(address feed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        sequencerFeed = IAggregatorV3(feed);
        emit SequencerFeedSet(feed);
    }

    function price(address token) public view returns (uint256 answer, uint8 decimals) {
        if (address(sequencerFeed) != address(0)) {
            (, int256 down, uint256 since,,) = sequencerFeed.latestRoundData();
            if (down != 0 || since == 0 || block.timestamp - since < SEQUENCER_GRACE) revert SequencerDown();
        }
        Feed memory f = feeds[token];
        if (address(f.feed) == address(0)) revert NoFeed();
        (, int256 raw,, uint256 updatedAt,) = f.feed.latestRoundData();
        if (updatedAt == 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > f.maxAge) revert StalePrice();
        if (raw <= 0 || uint256(raw) < f.minPrice || uint256(raw) > f.maxPrice) revert PriceOutOfRange();
        return (uint256(raw), f.feedDecimals);
    }

    /// Value of `amount` tokens in USDG units (6 decimals), rounded down.
    function valueOf(address token, uint256 amount) external view returns (uint256) {
        (uint256 p, uint8 d) = price(token);
        return Math.mulDiv(amount, p * 1e6, 10 ** (uint256(feeds[token].tokenDecimals) + d));
    }

    /// Tokens worth `usd` (6 decimals), rounded up.
    function amountFor(address token, uint256 usd) external view returns (uint256) {
        (uint256 p, uint8 d) = price(token);
        return Math.mulDiv(usd, 10 ** (uint256(feeds[token].tokenDecimals) + d), p * 1e6, Math.Rounding.Ceil);
    }
}
