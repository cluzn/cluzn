// Follows the chain: reads what is new, writes it down, and goes back when blocks were replaced.
import { BaseError } from 'viem';
import { SAFE, SAVE } from './config.js';
import { ChainMoved } from './source.js';
import { CopyMoved } from './store.js';

/** Places we were at, to go back to. Four minutes of them. */
const TRAIL = 24;

/** @typedef {import('./source.js').Position} Position */

/**
 * @param {object} parts
 * @param {import('./source.js').Source} parts.source
 * @param {import('./store.js').Store} parts.store
 * @param {bigint} parts.first the block of the deployment
 * @param {() => Promise<Parameters<import('./store.js').Store['addDay']>[1] | null>} parts.readPool
 * @param {bigint} [parts.safe]
 * @param {() => number} [parts.now]
 * @param {(line: string) => void} [parts.say]
 */
export function createIndexer({
  source,
  store,
  first,
  readPool,
  safe = SAFE,
  now = Date.now,
  say = console.log,
}) {
  /** What the database has. @type {Position | null} */
  let saved = null;
  /** How far we have read. Often further than the database, when nothing happened. @type {Position | null} */
  let reached = null;
  /** @type {Position[]} newest last */
  let trail = [];
  let savedAt = 0;
  let lastDay = '';
  let stopped = false;

  const start = async () => {
    saved = await store.position();
    reached = saved ?? (await source.block(first - 1n));
    trail = [reached];
    savedAt = 0;
    say(`Indexer: goes on after block ${reached.block}.`);
    return reached;
  };
  /** @param {Position} position */
  const arrive = (position) => {
    reached = position;
    trail = [...trail, position].slice(-TRAIL);
  };
  /** @param {Position} next @param {bigint} head @param {{ events?: import('./events.js').ChainEvent[], keep?: bigint }} [change] */
  const write = async (next, head, change) => {
    await store.write({ expected: saved, next, head, ...change });
    saved = { block: next.block, hash: next.hash };
    savedAt = now();
  };

  /** @param {Position} position */
  const stands = async ({ block, hash }) => (await source.block(block)).hash === hash;

  /** Back to the last block that is still the same. @param {bigint} head */
  const goBack = async (head) => {
    /** @type {Position | null} */
    let common = null;
    for (const place of [...trail].reverse()) {
      if (await stands(place)) {
        common = place;
        break;
      }
    }
    // Further back than we remember: every block with an event is a place whose hash we know.
    let below = trail[0].block;
    while (!common) {
      const places = await store.blocksBelow(below);
      for (const place of places) {
        if (await stands(place)) {
          common = place;
          break;
        }
        below = place.block;
      }
      if (places.length === 0) common = await source.block(first - 1n);
    }
    say(`Indexer: blocks after ${common.block} were replaced. They are read again.`);
    if (saved && saved.block > common.block) await write(common, head, { keep: common.block });
    trail = trail.filter(({ block }) => block < /** @type {Position} */ (common).block);
    arrive(common);
    return common;
  };

  /** @param {bigint} block the newest one we have */
  const daily = async (block) => {
    if (new Date(now()).toISOString().slice(0, 10) === lastDay) return;
    // The clock of the chain decides which day it is.
    const day = (await source.block(block)).time.slice(0, 10);
    if (day === lastDay) return;
    const pool = await readPool();
    if (pool) await store.addDay(day, pool);
    lastDay = day;
  };

  const round = async () => {
    let from = reached ?? (await start());
    const head = await source.head();
    const goal = head - safe;
    // Another node, and it knows less than the last one. The next answer will be better.
    if (goal < from.block) return;
    if (!(await stands(from))) from = await goBack(head);
    while (from.block < goal && !stopped) {
      const { events, position } = await source.read(from.block + 1n, goal);
      if (events.length > 0) {
        await write(position, head, { events });
        say(`Indexer: ${events.length} new up to block ${position.block}.`);
      }
      arrive(position);
      from = position;
    }
    if (from.block < goal) return;
    if (!saved || now() - savedAt >= SAVE) await write(from, head);
    await daily(from.block);
  };

  return {
    /** Everything up to now. */
    async poll() {
      try {
        await round();
      } catch (error) {
        // Whatever was not written is read again, and the database says from where.
        if (error instanceof CopyMoved) reached = null;
        // The full message of viem holds the address of the node, with our key in it.
        if (error instanceof BaseError) {
          throw new Error(`The chain could not be read. ${error.shortMessage.split('\n')[0]}`, {
            cause: error.name,
          });
        }
        if (!(error instanceof ChainMoved) && !(error instanceof CopyMoved)) throw error;
        say(`Indexer: ${error.message}. The next round reads it again.`);
      }
    },
    /** Ends a long way to the newest block after the part that is read now. */
    stop() {
      stopped = true;
    },
  };
}
