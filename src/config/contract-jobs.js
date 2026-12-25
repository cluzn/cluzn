// What each contract is there for, in the order in which the docs explain them.

/** @type {[import('./addresses.js').ContractName, string][]} */
export const CONTRACT_JOBS = [
  ['CluznPool', 'Deposits from lenders and all loans'],
  ['CluznRegistry', 'Agents, their owners and their wallets'],
  ['CluznScore', 'Repayment records and scores'],
  ['CluznStarter', 'First lines covered by the treasury'],
  ['CluznInvite', 'Lines backed by a sponsor'],
  ['CluznSeats', 'Lines backed by locked CLZN'],
  ['CluznCollateral', 'Lines backed by an accepted token'],
  ['CluznPriceBook', 'Checked token prices'],
  ['CluznCompute', 'Prepaid GPU minutes'],
  ['CluznToken', 'CLZN, a fixed supply of 1,000,000,000'],
  ['CluznStaking', 'Staked CLZN and its share of fees'],
  ['CluznRouter', 'Splits the fees'],
  ['CluznBurner', 'Buys CLZN and burns it'],
  ['CluznGuard', 'Pauses everything in an emergency'],
  ['CluznTimelock', 'Admin with a delay of 48 hours'],
  ['CluznLens', 'Read-only views for this site'],
];
