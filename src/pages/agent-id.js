/**
 * Agent ids are whole numbers from the registry. Anything else in the address is ignored.
 *
 * @param {string} search
 */
export function readAgentId(search) {
  const id = new URLSearchParams(search).get('id') ?? '';
  return /^[1-9]\d{0,77}$/.test(id) ? BigInt(id) : null;
}
