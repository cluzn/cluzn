// npm run indexer:verify compares up to 50 agents and 50 lines, picked at random, with the contracts.
// It changes nothing.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pool from '../../abi/CluznPool.json' with { type: 'json' };
import registry from '../../abi/CluznRegistry.json' with { type: 'json' };
import score from '../../abi/CluznScore.json' with { type: 'json' };
import { readEnv, workerShape } from '../../server/env.js';
import { getAddress } from '../../src/config/addresses.js';
import { SAFE } from './config.js';
import { storable } from './events.js';
import { startIndexer } from './start.js';

const COUNT = 50;
/** In the order of the contract. */
const STATUS = ['none', 'open', 'drawn', 'defaulted', 'closed'];
const ABIS = { CluznPool: pool, CluznRegistry: registry, CluznScore: score };

/** @param {unknown} seconds */
const toTime = (seconds) => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);
/** @param {Date | string | null} time */
const asTime = (time) => (time === null ? null : new Date(time).toISOString());

/** The columns of a row and what the contracts say about each. @param {any} row @param {any} chain */
export function compareAgent(row, { agent, record, scoreOf }) {
  return differences(`Agent ${row.agent_id}`, {
    owner: [row.owner, agent.owner.toLowerCase()],
    wallet: [row.wallet, agent.wallet.toLowerCase()],
    name: [row.name, storable(agent.name)],
    metadata_uri: [row.metadata_uri, storable(agent.metadataURI)],
    active: [row.active, agent.active],
    blocked: [row.blocked, agent.blocked],
    created_at: [asTime(row.created_at), toTime(agent.createdAt)],
    score: [row.score ?? 0, scoreOf],
    repaid: [row.repaid ?? 0, record.repaid],
    late: [row.late ?? 0, record.late],
    defaults: [row.defaults ?? 0, record.defaults],
    streak: [row.streak ?? 0, record.streak],
    volume: [row.volume ?? 0, record.volume],
  });
}
/** @param {any} row @param {any} line */
export function compareLine(row, line) {
  return differences(`Line ${row.line_id}`, {
    agent_id: [row.agent_id, line.agentId],
    backer: [row.backer, line.backer.toLowerCase()],
    status: [row.status, STATUS[line.status]],
    limit_amount: [row.limit_amount, line.limit],
    fee_bps: [row.fee_bps, line.feeBps],
    term_seconds: [row.term_seconds, line.term],
    principal: [row.principal, line.principal],
    fee: [row.fee, line.fee],
    drawn: [row.drawn, line.drawn],
    drawn_at: [asTime(row.drawn_at), toTime(line.drawnAt)],
    due_at: [asTime(row.due_at), toTime(line.dueAt)],
  });
}
/** @param {string} what @param {Record<string, [unknown, unknown]>} pairs [ours, theirs] */
const differences = (what, pairs) =>
  Object.entries(pairs)
    .filter(([, [ours, theirs]]) => String(ours) !== String(theirs))
    .map(([key, [ours, theirs]]) => `${what}, ${key}: we have ${ours}, the contract ${theirs}`);

/**
 * @param {Omit<NonNullable<ReturnType<typeof startIndexer>>, 'indexer' | 'first'> & { safe?: bigint }} parts
 * @returns {Promise<{ found: string[], agents: number, lines: number, moved: number } | null>} null: no copy yet
 */
export async function verify({ client, source, store, db, chainId, safe = SAFE }) {
  const copy = await store.position();
  if (!copy) return null;
  const blockNumber = (await source.head()) - safe;
  // The copy can be half an hour old, and the node forgets old balances sooner. So the contracts are
  // read now, and whatever has an event since then is left out: it is expected to differ.
  const moved = { agents: new Set(), lines: new Set(), newAgents: 0, newLines: 0 };
  for (let at = copy.block; at < blockNumber;) {
    const { events, position } = await source.read(at + 1n, blockNumber);
    for (const { name, source: from, args } of events) {
      if (args.agentId) moved.agents.add(args.agentId);
      if (args.lineId) moved.lines.add(args.lineId);
      if (from === 'CluznRegistry' && name === 'AgentRegistered') moved.newAgents += 1;
      if (from === 'CluznPool' && name === 'LineOpened') moved.newLines += 1;
    }
    at = position.block;
  }

  /** @param {keyof typeof ABIS} name @param {string} functionName @param {...unknown} args @returns {Promise<any>} */
  const read = (name, functionName, ...args) =>
    client.readContract({
      address: getAddress(name, chainId),
      abi: /** @type {import('viem').Abi} */ (ABIS[name]),
      functionName,
      args,
      blockNumber: blockNumber > copy.block ? blockNumber : copy.block,
    });
  const [agents, lines, [totals]] = await Promise.all([
    db.sql`SELECT a.*, s.score, s.repaid, s.late, s.defaults, s.streak, s.volume
      FROM agents a LEFT JOIN scores s USING (agent_id)
      WHERE NOT a.agent_id = ANY(${[...moved.agents]}::bigint[]) ORDER BY random() LIMIT ${COUNT}`,
    db.sql`SELECT * FROM lines
      WHERE NOT line_id = ANY(${[...moved.lines]}::bigint[]) ORDER BY random() LIMIT ${COUNT}`,
    db.sql`SELECT (SELECT count(*)::int FROM agents) AS agents,
      (SELECT count(*)::int FROM lines) AS lines`,
  ]);
  /** @type {string[]} */
  const found = [];
  const [agentCount, lineCount] = await Promise.all([
    read('CluznRegistry', 'agentCount'),
    read('CluznPool', 'lineCount'),
  ]);
  found.push(
    ...differences('All', {
      agents: [totals.agents + moved.newAgents, agentCount],
      lines: [totals.lines + moved.newLines, lineCount],
    }),
  );
  // One after the other, so that a public node does not refuse.
  for (const row of agents) {
    const [agent, record, scoreOf] = await Promise.all([
      read('CluznRegistry', 'agent', row.agent_id),
      read('CluznScore', 'record', row.agent_id),
      read('CluznScore', 'scoreOf', row.agent_id),
    ]);
    found.push(...compareAgent(row, { agent, record, scoreOf }));
  }
  for (const row of lines)
    found.push(...compareLine(row, await read('CluznPool', 'line', row.line_id)));
  return {
    found,
    agents: agents.length,
    lines: lines.length,
    moved: moved.agents.size + moved.lines.size,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const parts = startIndexer(readEnv(workerShape).values);
  try {
    const result = parts && (await verify(parts));
    if (!result) {
      if (parts) console.log('There is no copy of the chain yet. Start the worker first.');
      process.exitCode = 1;
    } else {
      for (const line of result.found) console.log(line);
      const { found, agents, lines, moved } = result;
      console.log(
        `${agents} agents and ${lines} lines compared, ${found.length} differences. ${moved} changed a moment ago and were left out.`,
      );
      if (found.length > 0) process.exitCode = 1;
    }
  } catch (error) {
    // Only the name: the message of viem holds the address of the node, with our key in it.
    const { name } = /** @type {Error} */ (error);
    console.error(`The chain or the database did not answer (${name}).`);
    process.exitCode = 1;
  }
}
