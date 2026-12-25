// ABIs as lines of Solidity. viem and ethers read them like JSON, a model reads them at a third of the length.

/** @typedef {{ type: string, name?: string, indexed?: boolean, components?: Param[] }} Param */

/** @param {Param} param @returns {string} */
const paramText = ({ type, name, indexed, components }) =>
  [
    type.startsWith('tuple')
      ? `(${(components ?? []).map(paramText).join(', ')})${type.slice('tuple'.length)}`
      : type,
    indexed && 'indexed',
    name,
  ]
    .filter(Boolean)
    .join(' ');

/** @param {any} item */
function itemText({ type, name, inputs = [], outputs = [], stateMutability: kind }) {
  if (type === 'receive') return 'receive() external payable';
  if (type === 'fallback') return `fallback() external${kind === 'payable' ? ' payable' : ''}`;
  return [
    `${[type, name].filter(Boolean).join(' ')}(${inputs.map(paramText).join(', ')})`,
    kind && kind !== 'nonpayable' && kind,
    outputs.length > 0 && `returns (${outputs.map(paramText).join(', ')})`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** @param {readonly any[]} abi @returns {string[]} */
export const abiText = (abi) => abi.map(itemText);
