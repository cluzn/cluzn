import { findAddress } from '../../config/addresses.js';
import { $$ } from '../../lib/dom.js';
import { address } from '../../ui/address.js';

/** The table itself is in the page. Only what is deployed gets its address here. */
export function setupContracts() {
  for (const place of $$('[data-contract]')) {
    const name = /** @type {import('../../config/addresses.js').ContractName} */ (
      place.dataset.contract
    );
    const value = findAddress(name);
    if (value) place.replaceChildren(address({ value }).element);
  }
}
