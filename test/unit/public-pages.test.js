// @vitest-environment jsdom
// What the board, the agent page and the status page make of the answers of the API.
import { describe, expect, it, vi } from 'vitest';
import { getAddress } from '../../src/config/addresses.js';
import { scoreOf } from '../../src/domain/score.js';
import { sayHappening } from '../../src/pages/agent/history.js';
import { readHappenings, readRecord } from '../../src/pages/agent/record.js';
import { rulesOf, shownScore, whyThisScore } from '../../src/pages/agent/why.js';
import { START, readAgents, readQuery, writeQuery } from '../../src/pages/board/agents.js';
import { allServices, readContracts, readServices } from '../../src/pages/status/services.js';

// The addresses of mainnet, because testnet has none.
vi.mock('../../src/config/chain.js', async (load) => {
  const real = /** @type {any} */ (await load());
  return { ...real, chain: real.selectChain('mainnet') };
});

const ME = `0x${'ab'.repeat(20)}`;
const TX = `0x${'cd'.repeat(32)}`;
const TIME = '2026-12-20T10:00:00.000Z';
const listed = {
  id: '4',
  rank: 1,
  name: 'Atlas',
  score: 90,
  record: { repaid: 2, late: 1, defaults: 0, streak: 1, volume: '45000000' },
  openDebt: '0',
  lastRepaidAt: null,
};
const answer = {
  agent: { ...listed, owner: ME, wallet: ME, active: true, createdAt: TIME, chainScore: 80 },
  loans: [
    { amount: '5000000', outcome: 'late', counted: true, txHash: TX, lineId: '1', time: TIME },
  ],
  loanCount: 1,
  lines: [{ id: '1', kind: 'starter', status: 'open', limit: '9', principal: '0', fee: '0' }],
};

describe('the board', () => {
  it('keeps its state in the address, and ignores what it does not know', () => {
    expect(readQuery('')).toEqual(START);
    expect(writeQuery({ ...START })).toBe('');
    const query = { page: 3, sort: 'debt', order: 'asc', show: 'line', search: 'a&b=1' };
    expect(readQuery(writeQuery(/** @type {any} */ (query)))).toEqual(query);
    expect(readQuery('?page=0&sort=drop&order=up&show=x')).toEqual(START);
    expect(readQuery('?page=99999999').page).toBe(1);
  });

  it('leaves out agents that are not complete', () => {
    const broken = [null, { ...listed, id: '../x' }, { ...listed, openDebt: 1.5 }, { id: '4' }];
    const { agents, total } = readAgents({ agents: [listed, ...broken], total: 5 });
    expect(agents).toHaveLength(1);
    expect(agents[0]).toMatchObject({ rank: 1, volume: 45_000_000n, debt: 0n, lastRepaidAt: null });
    expect(total).toBe(5);
    expect(readAgents(null)).toMatchObject({ agents: [], total: 0 });
  });
});

describe('the agent page', () => {
  it('reads an agent, and leaves out loans it cannot trust', () => {
    const agent = readRecord({
      ...answer,
      loans: [...answer.loans, { ...answer.loans[0], txHash: 'javascript:1' }, null],
    });
    expect(agent?.loans).toHaveLength(1);
    expect(agent?.lines[0]).toMatchObject({ state: 'open', limit: 9n, owed: 0n });
    expect(readRecord({ agent: listed })).toBeNull();
    expect(readRecord(null)).toBeNull();
  });

  it('adds up the rules to the score of the contract', () => {
    const records = [
      { repaid: 0, late: 0, defaults: 0, streak: 0, volume: 0n },
      { repaid: 2, late: 1, defaults: 0, streak: 1, volume: 45_999_999n },
      { repaid: 90, late: 3, defaults: 2, streak: 40, volume: 10n ** 30n },
    ];
    for (const record of records) expect(rulesOf(record).total).toBe(scoreOf(record));
    expect(rulesOf(records[1]).rules.map(({ points }) => points)).toEqual([
      '+40',
      '+45',
      '+30',
      '−25',
      'No cut',
    ]);
    expect(rulesOf(records[2]).rules.at(-1)?.points).toBe('÷4');
  });

  it('believes the contract when it says something else, and says so', () => {
    const agent = /** @type {import('../../src/pages/agent/record.js').AgentRecord} */ (
      readRecord(answer)
    );
    // 40 + 45 + 30 - 25 is 90. The contract says 80.
    expect(shownScore(agent)).toBe(80);
    expect(whyThisScore(agent).textContent).toContain('The score contract says 80');
    expect(whyThisScore(agent).textContent).toContain('add up to 90');
    const same = { ...agent, chainScore: 90 };
    expect(whyThisScore(same).textContent).toContain('the score contract also says 90');
    const silent = { ...agent, chainScore: null };
    expect(shownScore(silent)).toBe(90);
    expect(whyThisScore(silent).textContent).toContain('did not answer');
  });

  it('has words for everything in the history', () => {
    const kinds = {
      registered: 'Registered',
      profile_changed: 'Profile saved',
      wallet_changed: 'Wallet set to 0xabab…abab',
      owner_changed: 'New owner 0xabab…abab',
      blocked: 'Blocked from new loans',
      unblocked: 'No longer blocked',
      line_opened: 'Line 3 opened',
      line_closed: 'Line 3 closed',
      loan_drawn: 'Drew on line 3',
      loan_paid: 'Paid on line 3',
      repaid_on_time: 'Loan on line 3 repaid on time',
      repaid_late: 'Loan on line 3 repaid late',
      defaulted: 'Default on line 3',
    };
    const { events, next } = readHappenings({
      events: Object.keys(kinds).map((kind) => ({
        kind,
        txHash: TX,
        time: TIME,
        lineId: '3',
        address: ME,
      })),
      next: '5-1',
    });
    expect(events.map(sayHappening)).toEqual(Object.values(kinds));
    expect(next).toBe('5-1');
    expect(sayHappening({ ...events[0], kind: 'constructor' })).toBeNull();
  });
});

describe('the status page', () => {
  const now = Date.parse(TIME);
  const before = (/** @type {number} */ seconds) => new Date(now - seconds * 1000).toISOString();
  const status = {
    deployed: true,
    api: { state: 'working' },
    database: { state: 'slow' },
    rpc: { state: 'working', block: '146133375', blockTime: before(4) },
    indexer: { state: 'working', behind: 100, updatedAt: before(480) },
    ai: { state: 'not_started', model: null, lastAnswerAt: null },
    operator: { state: 'working', automatic: false, seenAt: before(30) },
    contracts: {
      state: 'working',
      list: [
        { name: 'CluznPool', address: ME, state: 'running' },
        { name: 'CluznToken', address: ME, state: 'always_on' },
      ],
    },
  };
  /** @param {object} [change] */
  const words = (change) =>
    Object.fromEntries(
      readServices({ ...status, ...change }, now).map(({ name, word, detail }) => [
        name,
        [word, detail],
      ]),
    );

  it('says how each part is doing in plain words', () => {
    expect(words()).toEqual({
      API: ['Working', ''],
      Database: ['Slow', ''],
      'Chain connection': ['Working', 'Block 146,133,375, 4 seconds ago'],
      Indexer: ['Working', '100 blocks behind at its report 8 minutes ago'],
      Assistant: ['Not started', ''],
      'Compute operator': ['Working', 'By hand, last seen 30 seconds ago'],
      Contracts: ['Working', '2 deployed, none paused'],
    });
  });

  it('tells an assistant that is starting from one that is down', () => {
    const ai = (/** @type {string} */ state) =>
      words({ ai: { state, model: 'qwen3:8b', lastAnswerAt: before(60) } }).Assistant;
    expect(ai('starting')).toEqual(['Starting', 'qwen3:8b, last answer 1 minute ago']);
    expect(ai('down')[0]).toBe('Down');
  });

  it('does not call a chain that stands still or a late copy working', () => {
    const late = words({
      rpc: { ...status.rpc, blockTime: before(600) },
      indexer: { ...status.indexer, behind: 90_000 },
      contracts: {
        state: 'working',
        list: [
          { name: 'CluznPool', address: ME, state: 'paused' },
          { name: 'CluznScore', address: ME, state: 'down' },
        ],
      },
    });
    expect(late['Chain connection'][0]).toBe('Slow');
    expect(late.Indexer[0]).toBe('Slow');
    expect(late.Contracts).toEqual(['Down', '1 of 2 did not answer']);
    const off = words({
      deployed: false,
      rpc: { state: 'down' },
      indexer: { state: 'unknown' },
      operator: { state: 'unknown' },
    });
    expect(off['Chain connection']).toEqual(['Down', '']);
    const fresh = words({ rpc: { ...status.rpc, blockTime: before(1) } });
    expect(fresh['Chain connection'][1]).toMatch(/, 1 second ago$/);
    expect(off.Indexer[0]).toBe('Not known');
    expect(off.Contracts).toEqual(['Not started', 'Not deployed yet']);
    expect(allServices('Down', 'Not known').map(({ word }) => word)).toEqual([
      'Down',
      ...Array(6).fill('Not known'),
    ]);
  });

  it('says of each contract whether it runs', () => {
    expect(readContracts(status)).toMatchObject([
      { name: 'CluznPool', word: 'Running', note: '' },
      { name: 'CluznToken', word: 'Running', note: 'Cannot be paused' },
    ]);
  });

  it('shows only our own addresses, whatever the answer says', () => {
    const [pool, token] = readContracts(status);
    expect(pool.address).toBe(getAddress('CluznPool', 4663));
    expect(token.address).toBe(getAddress('CluznToken', 4663));
    for (const name of ['CluznPool2', 'constructor', '__proto__', undefined, 7, null]) {
      const list = [{ name, state: 'running', address: ME }];
      expect(readContracts({ contracts: { list } }), String(name)).toEqual([]);
    }
  });
});
