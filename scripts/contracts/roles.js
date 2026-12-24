// Who holds which role. The contracts cannot list their members, so the list comes from their events.
import { keccak256, parseAbi, toHex, zeroHash } from 'viem';

const EVENTS = parseAbi([
  'event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender)',
  'event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender)',
]);

const NAMES = [
  'PAUSER_ROLE',
  'MODERATOR_ROLE',
  'POOL_ROLE',
  'BACKER_ROLE',
  'SPONSOR_ROLE',
  'PRICE_ROLE',
  'OPERATOR_ROLE',
  'REWARDER_ROLE',
  'KEEPER_ROLE',
  'GUARDIAN_ROLE',
  'PROPOSER_ROLE',
  'EXECUTOR_ROLE',
  'CANCELLER_ROLE',
];

/** @type {Record<string, `0x${string}`>} */
export const ROLES = {
  DEFAULT_ADMIN_ROLE: zeroHash,
  ...Object.fromEntries(NAMES.map((name) => [name, keccak256(toHex(name))])),
};

/** @param {string} hash */
const nameOf = (hash) => Object.keys(ROLES).find((name) => ROLES[name] === hash) ?? hash;

/**
 * Reads a long range in pieces and halves the piece when the RPC refuses it.
 *
 * @param {import('viem').PublicClient} client
 * @param {{ address: `0x${string}`[], fromBlock: bigint, toBlock: bigint }} range
 * @returns {Promise<any[]>}
 */
async function readEvents(client, { address, fromBlock, toBlock }) {
  try {
    return await client.getLogs({ address, events: EVENTS, fromBlock, toBlock, strict: true });
  } catch (error) {
    // A range this small is not the problem, so the RPC is.
    if (toBlock - fromBlock < 500n) throw error;
    const middle = (fromBlock + toBlock) / 2n;
    return [
      ...(await readEvents(client, { address, fromBlock, toBlock: middle })),
      ...(await readEvents(client, { address, fromBlock: middle + 1n, toBlock })),
    ];
  }
}

/**
 * @param {import('viem').PublicClient} client
 * @param {{ addresses: Record<string, `0x${string}`>, fromBlock: bigint, toBlock: bigint }} options
 * @returns {Promise<{ contract: string, role: string, account: `0x${string}` }[]>} the holders at toBlock
 */
export async function readHolders(client, { addresses, fromBlock, toBlock }) {
  const contracts = new Map(
    Object.entries(addresses).map(([name, address]) => [address.toLowerCase(), name]),
  );
  const logs = await readEvents(client, {
    address: Object.values(addresses),
    fromBlock,
    toBlock,
  });
  const holders = new Map();
  for (const { address, eventName, args } of logs) {
    const key = `${address}:${args.role}:${args.account}`.toLowerCase();
    if (eventName === 'RoleRevoked') holders.delete(key);
    else {
      holders.set(key, {
        contract: /** @type {string} */ (contracts.get(address.toLowerCase())),
        role: nameOf(args.role),
        account: args.account,
      });
    }
  }
  return [...holders.values()];
}
