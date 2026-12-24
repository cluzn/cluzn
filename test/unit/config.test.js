import { afterEach, describe, expect, it, vi } from 'vitest';
import { robinhood, robinhoodTestnet } from 'viem/chains';

/** @param {string} name */
async function load(name) {
  vi.resetModules();
  vi.stubEnv('VITE_CHAIN', name);
  const chain = await import('../../src/config/chain.js');
  const addresses = await import('../../src/config/addresses.js');
  return { ...chain, ...addresses };
}
afterEach(() => vi.unstubAllEnvs());

const HASH = `0x${'ab'.repeat(32)}`;

describe('chain', () => {
  it('follows VITE_CHAIN and falls back to the testnet', async () => {
    expect((await load('mainnet')).chain.id).toBe(robinhood.id);
    expect((await load('testnet')).chain.id).toBe(robinhoodTestnet.id);
    expect((await load('')).chain.id).toBe(robinhoodTestnet.id);
    await expect(load('main')).rejects.toThrow('VITE_CHAIN');
  });

  it('links to the explorer of the chosen chain', async () => {
    const { transactionLink, addressLink } = await load('mainnet');
    const explorer = robinhood.blockExplorers.default.url;
    expect(transactionLink(HASH)).toBe(`${explorer}/tx/${HASH}`);
    expect(() => transactionLink('0x12')).toThrow(TypeError);
    expect(() => addressLink('../evil')).toThrow(TypeError);
  });
});

describe('addresses', () => {
  it('says clearly what is not deployed on the testnet', async () => {
    const { findAddress, getAddress, isDeployed, chain } = await load('testnet');
    expect(findAddress('CluznPool')).toBeNull();
    expect(isDeployed()).toBe(false);
    expect(() => getAddress('CluznPool')).toThrow(`CluznPool is not deployed on chain ${chain.id}`);
    expect(() => getAddress('usdg')).toThrow('usdg is not deployed');
  });

  it('has a different address with a correct checksum for each contract on mainnet', async () => {
    const { isDeployed, listAddresses } = await load('mainnet');
    const { getAddress: checksum } = await import('viem');
    const all = listAddresses(robinhood.id);
    expect(isDeployed()).toBe(true);
    expect(new Set(all.map(({ address }) => address)).size).toBe(17);
    for (const { address } of all) {
      expect(checksum(/** @type {`0x${string}`} */ (address.toLowerCase()))).toBe(address);
    }
  });

  it('refuses unknown contracts and chains', async () => {
    const { getAddress, isDeployed } = await load('testnet');
    // @ts-expect-error not a contract
    expect(() => getAddress('constructor')).toThrow('Unknown contract');
    expect(() => isDeployed(1)).toThrow('does not run on chain 1');
  });
});
