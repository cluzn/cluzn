import { findAddress } from '../config/addresses.js';
import { address } from '../ui/address.js';
import { table } from '../ui/table.js';
import { fillSlot } from './parts.js';

/** @type {[import('../config/addresses.js').ContractName, string][]} */
const contracts = [
  ['CluznToken', 'CLZN, a fixed supply of 1,000,000,000'],
  ['CluznRegistry', 'Agents, their owners and their wallets'],
  ['CluznScore', 'Repayment records and scores'],
  ['CluznPool', 'Deposits from lenders and all loans'],
  ['CluznStarter', 'First lines covered by the treasury'],
  ['CluznInvite', 'Lines backed by a sponsor'],
  ['CluznSeats', 'Lines backed by locked CLZN'],
  ['CluznPriceBook', 'Checked token prices'],
  ['CluznCollateral', 'Lines backed by an accepted token'],
  ['CluznCompute', 'Prepaid GPU minutes'],
  ['CluznStaking', 'Staked CLZN and its share of fees'],
  ['CluznRouter', 'Splits the fees'],
  ['CluznBurner', 'Buys CLZN and burns it'],
  ['CluznGuard', 'Pauses everything in an emergency'],
  ['CluznTimelock', 'Admin with a delay of 48 hours'],
  ['CluznLens', 'Read-only views for this site'],
];

fillSlot(
  'contracts',
  table({
    caption: 'Contracts and their addresses',
    columns: [
      { key: 'name', label: 'Contract', cell: ([name]) => name },
      { key: 'job', label: 'What it does', cell: ([, job]) => job },
      {
        key: 'address',
        label: 'Address',
        cell([name]) {
          const value = findAddress(name);
          return value ? address({ value }).element : 'Not deployed yet';
        },
      },
    ],
    rows: contracts,
  }).element,
);
