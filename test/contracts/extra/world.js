// The deployed contracts with a few people in them, and short words for what they do.
import { expect } from 'vitest';
import { maxUint256, toFunctionSelector } from 'viem';
import { formatAbiItem } from 'viem/utils';
import { startLocalChain, usd } from '../../chain/local.js';

export { usd };
export const DAY = 86_400;
const NAMES = /** @type {const} */ (['lender', 'atlas', 'beta', 'sponsor', 'stranger']);
/** @typedef {typeof NAMES[number]} Name */
/** @typedef {`0x${string}`} Hex */

/** Atlas is the owner and wallet of agent 1, Beta of agent 2. The pool holds 500 USDG. */
export async function startWorld() {
  const chain = await startLocalChain();
  const a = chain.addresses;
  /** @type {any} */
  const who = {};
  for (const [i, name] of NAMES.entries()) {
    who[name] = await chain.actAs(/** @type {Hex} */ (`0x${String(i + 1).repeat(40)}`));
    await chain.giveUsdg(who[name], 2_000);
    for (const spender of ['CluznPool', 'CluznInvite', 'CluznCompute', 'CluznCollateral']) {
      await chain.send(who[name], 'TestUSDG', a.usdg, 'approve', [a[spender], maxUint256]);
    }
  }
  /** @param {Name | Hex} from @param {string} name @param {string} functionName @param {...unknown} args */
  const call = (from, name, functionName, ...args) =>
    chain.send(who[from] ?? from, name, a[name], functionName, args);
  /** @param {string} name @param {string} functionName @param {...unknown} args @returns {Promise<any>} */
  const read = (name, functionName, ...args) =>
    chain.client.readContract({
      address: a[name],
      abi: chain.artifacts[name].abi,
      functionName,
      args,
    });
  await call('atlas', 'CluznRegistry', 'register', 'Atlas', '');
  await call('beta', 'CluznRegistry', 'register', 'Beta', '');
  await call('lender', 'CluznPool', 'deposit', usd(500), who.lender);
  return {
    chain,
    a,
    who: /** @type {Record<Name, Hex>} */ (who),
    call,
    read,
    /** @param {Name} name */
    usdg: (name) => chain.balance(a.usdg, who[name]),
    /** A line that the sponsor backs. @param {number} amount @param {{ agent?: bigint, from?: Name }} [options] @returns {Promise<bigint>} */
    async line(amount, { agent = 1n, from = 'sponsor' } = {}) {
      await call(from, 'CluznInvite', 'invite', agent, usd(amount), maxUint256);
      return read('CluznPool', 'lineCount');
    },
    /** @param {Promise<unknown>} work @param {string} error the name of the error in the contracts */
    async refuses(work, error) {
      const refusal = await work.then(
        () => null,
        (reason) => reason,
      );
      if (refusal === null) throw new Error(`It worked, but should have been ${error}`);
      // The chain in memory only gives the code of an error.
      const [, code] = /return data: (0x[0-9a-f]{8})/.exec(refusal.message) ?? [];
      expect(namesOfErrors(chain.artifacts).get(code) ?? refusal.message).toContain(error);
    },
  };
}

/** The names behind the codes. @param {Record<string, { abi: any[] }>} artifacts */
const namesOfErrors = (artifacts) =>
  new Map(
    Object.values(artifacts).flatMap(({ abi }) =>
      abi
        .filter(({ type }) => type === 'error')
        .map((item) => [toFunctionSelector(formatAbiItem(item)), item.name]),
    ),
  );
/** @typedef {Awaited<ReturnType<typeof startWorld>>} World */
