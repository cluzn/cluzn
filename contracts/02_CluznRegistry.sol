// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "./CluznBase.sol";

/// Identity for AI agents. The owner is the person or company; the wallet is the key the agent signs with.
contract CluznRegistry is CluznAccess, ICluznRegistry {
    bytes32 public constant MODERATOR_ROLE = keccak256("MODERATOR_ROLE");

    struct Agent {
        address owner;
        address wallet;
        address pendingOwner;
        address pendingWallet;
        uint64 createdAt;
        bool active; // set by the owner
        bool blocked; // set by a moderator
        string name;
        string metadataURI;
    }

    uint256 public agentCount;
    mapping(uint256 id => Agent) private _agents;
    mapping(address wallet => uint256 id) public agentByWallet;

    event AgentRegistered(uint256 indexed agentId, address indexed owner, address indexed wallet, string name, string metadataURI);
    event WalletProposed(uint256 indexed agentId, address indexed wallet);
    event WalletChanged(uint256 indexed agentId, address indexed wallet);
    event OwnerProposed(uint256 indexed agentId, address indexed owner);
    event OwnerChanged(uint256 indexed agentId, address indexed owner);
    event ProfileChanged(uint256 indexed agentId, string name, string metadataURI, bool active);
    event BlockedSet(uint256 indexed agentId, bool blocked);

    error NotOwner();
    error NotProposed();
    error WalletTaken();
    error UnknownAgent();

    constructor(address admin) CluznAccess(admin) {}

    modifier onlyAgentOwner(uint256 id) {
        if (_agents[id].owner != msg.sender) revert NotOwner();
        _;
    }

    /// The caller becomes both owner and wallet. Move the wallet to a separate agent key afterwards.
    function register(string calldata name, string calldata metadataURI) external whenNotPaused returns (uint256 id) {
        _checkText(name, metadataURI);
        if (agentByWallet[msg.sender] != 0) revert WalletTaken();
        id = ++agentCount;
        Agent storage a = _agents[id];
        a.owner = msg.sender;
        a.wallet = msg.sender;
        a.createdAt = uint64(block.timestamp);
        a.active = true;
        a.name = name;
        a.metadataURI = metadataURI;
        agentByWallet[msg.sender] = id;
        emit AgentRegistered(id, msg.sender, msg.sender, name, metadataURI);
    }

    function setProfile(uint256 id, string calldata name, string calldata metadataURI, bool active) external onlyAgentOwner(id) {
        _checkText(name, metadataURI);
        Agent storage a = _agents[id];
        a.name = name;
        a.metadataURI = metadataURI;
        a.active = active;
        emit ProfileChanged(id, name, metadataURI, active);
    }

    function proposeWallet(uint256 id, address wallet) external onlyAgentOwner(id) {
        _agents[id].pendingWallet = wallet;
        emit WalletProposed(id, wallet);
    }

    /// Called by the new wallet itself, which proves its key works before it can hold debt.
    function acceptWallet(uint256 id) external {
        Agent storage a = _agents[id];
        if (a.pendingWallet != msg.sender) revert NotProposed();
        if (agentByWallet[msg.sender] != 0) revert WalletTaken();
        delete agentByWallet[a.wallet];
        a.wallet = msg.sender;
        a.pendingWallet = address(0);
        agentByWallet[msg.sender] = id;
        emit WalletChanged(id, msg.sender);
    }

    function proposeOwner(uint256 id, address newOwner) external onlyAgentOwner(id) {
        _agents[id].pendingOwner = newOwner;
        emit OwnerProposed(id, newOwner);
    }

    function acceptOwner(uint256 id) external {
        Agent storage a = _agents[id];
        if (a.pendingOwner != msg.sender) revert NotProposed();
        a.owner = msg.sender;
        a.pendingOwner = address(0);
        emit OwnerChanged(id, msg.sender);
    }

    /// Stops new borrowing only. Repaying, closing and withdrawing keep working.
    function setBlocked(uint256 id, bool blocked) external onlyRole(MODERATOR_ROLE) {
        if (_agents[id].owner == address(0)) revert UnknownAgent();
        _agents[id].blocked = blocked;
        emit BlockedSet(id, blocked);
    }

    function agent(uint256 id) external view returns (Agent memory) {
        return _agents[id];
    }

    function walletOf(uint256 id) external view returns (address) {
        return _agents[id].wallet;
    }

    function ownerOf(uint256 id) external view returns (address) {
        return _agents[id].owner;
    }

    function canBorrow(uint256 id) external view returns (bool) {
        Agent storage a = _agents[id];
        return a.active && !a.blocked && a.owner != address(0);
    }

    function controls(address account, uint256 id) external view returns (bool) {
        Agent storage a = _agents[id];
        return account != address(0) && (account == a.owner || account == a.wallet);
    }

    function _checkText(string calldata name, string calldata uri) private pure {
        if (bytes(name).length == 0 || bytes(name).length > 48 || bytes(uri).length > 256) revert BadValue();
    }
}
