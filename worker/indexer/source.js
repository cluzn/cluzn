// Reads blocks and events from a node, as many at a time as it allows.
import { BaseError, TimeoutError } from 'viem';
import { SPAN } from './config.js';

/** Blocks that are read at the same time. */
const WIDTH = 8;
/** After a refusal, larger questions are tried again only after this many that worked. */
const PATIENCE = 20;

/** @typedef {{ block: bigint, hash: string }} Position */
/** @typedef {import('./events.js').ChainEvent} ChainEvent */

/** The chain replaced a block while we read it. The next round starts from firm ground. */
export class ChainMoved extends Error {}

/** True when the node answers, but not for this many blocks. A busy node or no network is something else:
 * smaller questions would only be more of them. @param {unknown} error */
export function wantsLess(error) {
  if (!(error instanceof BaseError)) return false;
  const reason = error.walk((step) => {
    const { code, status } = /** @type {{ code?: unknown, status?: unknown }} */ (step);
    return (
      step instanceof TimeoutError ||
      (typeof code === 'number' && code < 0) ||
      status === 400 ||
      status === 413
    );
  });
  return reason !== null && !/rate limit|too many requests/i.test(error.message);
}

/**
 * @param {object} options
 * @param {import('viem').PublicClient} options.client
 * @param {import('./events.js').Decoder} options.decoder
 * @param {bigint} [options.span]
 */
export function createSource({ client, decoder, span: most = SPAN }) {
  let span = most;
  let worked = 0;

  /** @param {bigint} blockNumber @returns {Promise<Position & { time: string }>} */
  const block = async (blockNumber) => {
    const { hash, timestamp } = await client.getBlock({ blockNumber });
    return {
      block: blockNumber,
      hash: hash.toLowerCase(),
      time: new Date(Number(timestamp) * 1000).toISOString(),
    };
  };

  /** The times come from the blocks, because the public node writes a zero into its events.
   * @param {Omit<ChainEvent, 'time'>[]} events @returns {Promise<ChainEvent[]>} */
  const withTimes = async (events) => {
    const numbers = [...new Set(events.map((event) => event.block))];
    /** @type {Map<bigint, Awaited<ReturnType<typeof block>>>} */
    const blocks = new Map();
    for (let i = 0; i < numbers.length; i += WIDTH) {
      const found = await Promise.all(numbers.slice(i, i + WIDTH).map(block));
      for (const item of found) blocks.set(item.block, item);
    }
    return events.map((event) => {
      const { hash, time } = /** @type {Position & { time: string }} */ (blocks.get(event.block));
      if (hash !== event.blockHash) throw new ChainMoved(`Block ${event.block} was replaced`);
      return { ...event, time };
    });
  };

  return {
    /** @returns {Promise<bigint>} */
    head: () => client.getBlockNumber({ cacheTime: 0 }),
    block,

    /**
     * The events from a block on, oldest first, up to `to` or as far as one question reaches.
     *
     * @param {bigint} from
     * @param {bigint} to
     * @returns {Promise<{ events: ChainEvent[], position: Position }>}
     */
    async read(from, to) {
      for (;;) {
        const end = from + span - 1n < to ? from + span - 1n : to;
        const { hash } = await block(end);
        let logs;
        try {
          logs = await client.getLogs({
            address: decoder.addresses,
            fromBlock: from,
            toBlock: end,
          });
        } catch (error) {
          if (end === from || !wantsLess(error)) throw error;
          span = (end - from + 1n) / 2n;
          worked = 0;
          continue;
        }
        const events = await withTimes(
          logs
            .map((log) => decoder.decode(/** @type {any} */ (log)))
            .filter((event) => event !== null)
            .sort((a, b) => Number(a.block - b.block) || a.logIndex - b.logIndex),
        );
        // Asked again: between the two answers the block at the end may have been replaced.
        if ((await block(end)).hash !== hash) throw new ChainMoved(`Block ${end} was replaced`);
        worked += 1;
        if (worked >= PATIENCE && span < most) {
          span = span * 2n < most ? span * 2n : most;
          worked = 0;
        }
        return { events, position: { block: end, hash } };
      }
    },
  };
}
/** @typedef {ReturnType<typeof createSource>} Source */
