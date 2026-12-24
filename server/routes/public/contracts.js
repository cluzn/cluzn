import { listAddresses } from '../../../src/config/addresses.js';

/** Only contracts that have an address. An empty place is not something to copy.
 * @param {import('../../create-app.js').Services} services */
export const contracts = ({ chain, deployed }) => {
  const explorer = chain.blockExplorers?.default.url.replace(/\/$/, '');
  return () => ({
    deployed,
    chain: { id: chain.id, name: chain.name },
    contracts: listAddresses(chain.id).map(({ name, address }) => ({
      name,
      address,
      explorer: `${explorer}/address/${address}`,
    })),
  });
};
