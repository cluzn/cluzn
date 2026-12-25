// The copy of the chain in our database. Events, tables and the place where to go on are always written
// together, so a crash leaves either all of it or nothing.
import { BATCH } from './config.js';
import { createBook } from './book.js';

/** Any fixed number. Whoever holds this lock is the only one who writes here. */
const LOCK = 4_663_009;

/** @typedef {import('../../server/db.js').Sql} Sql */
/** @typedef {import('./events.js').ChainEvent} ChainEvent */
/** @typedef {import('./source.js').Position} Position */

/** Somebody else wrote since we last looked, for example a rebuild. */
export class CopyMoved extends Error {}

/** @param {ChainEvent[]} events @param {string} name */
const ids = (events, name) => [
  ...new Set(events.map(({ args }) => args[name]).filter((id) => typeof id === 'string')),
];

/** @param {Sql} sql @param {ReturnType<typeof createBook>} book @param {ChainEvent[]} events */
async function load(sql, { tables }, events) {
  const [agents, lines, gpus, orders, jobs] = [
    'agentId',
    'lineId',
    'gpuId',
    'orderId',
    'jobId',
  ].map((name) => ids(events, name));
  /** @param {keyof typeof tables} table @param {string} key @param {any[]} rows */
  const keep = (table, key, rows) => {
    for (const row of rows) tables[table].set(String(row[key]), row);
  };
  // One after the other: they share one connection.
  if (agents.length > 0) {
    keep(
      'agents',
      'agent_id',
      await sql`SELECT * FROM agents WHERE agent_id = ANY(${agents}::bigint[])`,
    );
    keep(
      'scores',
      'agent_id',
      await sql`SELECT * FROM scores WHERE agent_id = ANY(${agents}::bigint[])`,
    );
  }
  if (lines.length > 0) {
    keep(
      'lines',
      'line_id',
      await sql`SELECT * FROM lines WHERE line_id = ANY(${lines}::bigint[])`,
    );
  }
  if (gpus.length > 0) {
    keep(
      'gpu_models',
      'gpu_id',
      await sql`SELECT * FROM gpu_models WHERE gpu_id = ANY(${gpus}::bigint[])`,
    );
  }
  if (orders.length > 0) {
    keep(
      'compute_orders',
      'order_id',
      await sql`SELECT * FROM compute_orders WHERE order_id = ANY(${orders}::bigint[])`,
    );
  }
  if (jobs.length > 0) {
    keep(
      'compute_jobs',
      'job_id',
      await sql`SELECT * FROM compute_jobs WHERE job_id = ANY(${jobs}::bigint[])`,
    );
  }
}

/** @param {Sql} sql @param {ReturnType<typeof createBook>} book */
async function save(sql, { tables, repayments, prices }) {
  /** @param {Iterable<any>} rows */
  const json = (rows) => JSON.stringify([...rows]);
  const { agents, lines, scores, gpu_models: gpus } = tables;
  const { compute_orders: orders, compute_jobs: jobs } = tables;
  if (agents.size > 0) {
    await sql`
      INSERT INTO agents
      SELECT * FROM jsonb_populate_recordset(NULL::agents, ${json(agents.values())}::jsonb)
      ON CONFLICT (agent_id) DO UPDATE SET owner = excluded.owner, wallet = excluded.wallet,
        name = excluded.name, metadata_uri = excluded.metadata_uri, active = excluded.active,
        blocked = excluded.blocked, updated_block = excluded.updated_block`;
  }
  if (lines.size > 0) {
    await sql`
      INSERT INTO lines
      SELECT * FROM jsonb_populate_recordset(NULL::lines, ${json(lines.values())}::jsonb)
      ON CONFLICT (line_id) DO UPDATE SET status = excluded.status, principal = excluded.principal,
        fee = excluded.fee, drawn = excluded.drawn, drawn_at = excluded.drawn_at,
        due_at = excluded.due_at, updated_block = excluded.updated_block`;
  }
  if (repayments.length > 0) {
    await sql`
      INSERT INTO repayments
      SELECT * FROM jsonb_populate_recordset(NULL::repayments, ${json(repayments)}::jsonb)`;
  }
  if (scores.size > 0) {
    await sql`
      INSERT INTO scores
      SELECT * FROM jsonb_populate_recordset(NULL::scores, ${json(scores.values())}::jsonb)
      ON CONFLICT (agent_id) DO UPDATE SET score = excluded.score, repaid = excluded.repaid,
        late = excluded.late, defaults = excluded.defaults, streak = excluded.streak,
        volume = excluded.volume, updated_block = excluded.updated_block`;
  }
  if (gpus.size > 0) {
    await sql`
      INSERT INTO gpu_models
      SELECT * FROM jsonb_populate_recordset(NULL::gpu_models, ${json(gpus.values())}::jsonb)
      ON CONFLICT (gpu_id) DO UPDATE SET name = excluded.name, enabled = excluded.enabled,
        price_per_hour = excluded.price_per_hour, updated_at = excluded.updated_at,
        updated_block = excluded.updated_block`;
  }
  if (prices.length > 0) {
    await sql`
      INSERT INTO gpu_price_history
      SELECT * FROM jsonb_populate_recordset(NULL::gpu_price_history, ${json(prices)}::jsonb)`;
  }
  if (orders.size > 0) {
    await sql`
      INSERT INTO compute_orders
      SELECT * FROM jsonb_populate_recordset(NULL::compute_orders, ${json(orders.values())}::jsonb)
      ON CONFLICT (order_id) DO UPDATE SET status = excluded.status, released = excluded.released,
        minutes_used = excluded.minutes_used, minutes_in_jobs = excluded.minutes_in_jobs,
        updated_block = excluded.updated_block`;
  }
  if (jobs.size > 0) {
    await sql`
      INSERT INTO compute_jobs
      SELECT * FROM jsonb_populate_recordset(NULL::compute_jobs, ${json(jobs.values())}::jsonb)
      ON CONFLICT (job_id) DO UPDATE SET status = excluded.status,
        minutes_used = excluded.minutes_used, started_at = excluded.started_at,
        settled_at = excluded.settled_at, updated_block = excluded.updated_block`;
  }
}

/** Everything that is worked out from the events. pool_daily is not: the chain forgets old balances.
 * @param {Sql} sql */
async function clearTables(sql) {
  await sql`DELETE FROM compute_jobs`;
  await sql`DELETE FROM compute_orders`;
  await sql`DELETE FROM gpu_price_history`;
  await sql`DELETE FROM gpu_models`;
  await sql`DELETE FROM scores`;
  await sql`DELETE FROM repayments`;
  await sql`DELETE FROM lines`;
  await sql`DELETE FROM agents`;
}

/**
 * @param {object} options
 * @param {import('../../server/db.js').Db} options.db
 * @param {number} options.chainId
 * @param {import('./events.js').Decoder} options.decoder
 */
export function createStore({ db, chainId, decoder }) {
  /** @param {Sql} sql @param {ChainEvent[]} events new ones, in the order of the chain */
  const applyAll = async (sql, events) => {
    for (let i = 0; i < events.length; i += BATCH) {
      const some = events.slice(i, i + BATCH);
      const book = createBook(decoder);
      await load(sql, book, some);
      const before = Object.values(book.tables).map((rows) => new Map(rows));
      for (const event of some) book.apply(event);
      // Rows that were only looked at stay as they are.
      for (const [at, rows] of Object.values(book.tables).entries()) {
        for (const [id, row] of rows) if (before[at].get(id) === row) rows.delete(id);
      }
      await save(sql, book);
    }
  };

  /** Leaves out what is there already. @param {Sql} sql @param {ChainEvent[]} events */
  const addEvents = async (sql, events) => {
    /** @type {ChainEvent[]} */
    const added = [];
    for (let i = 0; i < events.length; i += BATCH) {
      const some = events.slice(i, i + BATCH);
      const rows = some.map((event) => ({
        chain_id: chainId,
        tx_hash: event.txHash,
        log_index: event.logIndex,
        block_number: String(event.block),
        block_hash: event.blockHash,
        block_time: event.time,
        contract: event.contract,
        name: event.name,
        args: event.args,
      }));
      const found = await sql`
        INSERT INTO chain_events
        SELECT * FROM jsonb_populate_recordset(NULL::chain_events, ${JSON.stringify(rows)}::jsonb)
        ON CONFLICT DO NOTHING RETURNING tx_hash, log_index`;
      const fresh = new Set(found.map((row) => `${row.tx_hash}:${row.log_index}`));
      for (const event of some) {
        // Deleted, so that a second copy of it in the same answer is not counted.
        if (fresh.delete(`${event.txHash}:${event.logIndex}`)) added.push(event);
      }
    }
    return added;
  };

  /** Works all tables out again from the events that are left. @param {Sql} sql */
  const replay = async (sql) => {
    await clearTables(sql);
    let [block, index] = ['-1', -1];
    for (;;) {
      const rows = await sql`
        SELECT * FROM chain_events
        WHERE chain_id = ${chainId} AND (block_number, log_index) > (${block}::bigint, ${index}::int)
        ORDER BY block_number, log_index LIMIT ${BATCH}`;
      if (rows.length === 0) return;
      await applyAll(
        sql,
        rows.map((row) => ({
          txHash: row.tx_hash,
          logIndex: row.log_index,
          block: BigInt(row.block_number),
          blockHash: row.block_hash,
          time: new Date(row.block_time).toISOString(),
          contract: row.contract,
          source: decoder.nameOf(row.contract) ?? '',
          name: row.name,
          args: row.args,
        })),
      );
      ({ block_number: block, log_index: index } = rows[rows.length - 1]);
    }
  };

  /** @param {Sql} sql @returns {Promise<Position | null>} */
  const position = async (sql) => {
    const rows = await sql`SELECT chain_id, last_block, last_block_hash FROM indexer_state`;
    const row = rows.find((item) => Number(item.chain_id) === chainId);
    if (rows.length > 0 && !row) {
      throw new Error(
        'This database holds the copy of another chain. Use a database for each chain.',
      );
    }
    return row ? { block: BigInt(row.last_block), hash: row.last_block_hash } : null;
  };
  /** @param {Sql} sql @param {Position} next @param {bigint} head */
  const setPosition = (sql, { block, hash }, head) => sql`
    INSERT INTO indexer_state (chain_id, last_block, last_block_hash, head_block, updated_at)
    VALUES (${chainId}, ${String(block)}, ${hash}, ${String(head)}, now())
    ON CONFLICT (chain_id) DO UPDATE SET last_block = excluded.last_block,
      last_block_hash = excluded.last_block_hash, head_block = excluded.head_block, updated_at = now()`;

  return {
    /** Where the copy ends. Null when there is none yet. */
    position: () => position(db.sql),

    /**
     * Writes everything that belongs together, or nothing.
     *
     * @param {object} step
     * @param {Position | null} step.expected where the copy ends as far as we know
     * @param {Position} step.next where it ends afterwards
     * @param {bigint} step.head the newest block
     * @param {ChainEvent[]} [step.events] in the order of the chain
     * @param {bigint} [step.keep] forgets everything after this block first
     */
    write: ({ expected, next, head, events = [], keep }) =>
      db.tx(async (sql) => {
        await sql`SELECT pg_advisory_xact_lock(${LOCK})`;
        const now = await position(sql);
        if (now?.block !== expected?.block || now?.hash !== expected?.hash) {
          throw new CopyMoved('Somebody else wrote to the copy of the chain');
        }
        if (keep !== undefined) {
          await sql`
            DELETE FROM chain_events
            WHERE chain_id = ${chainId} AND block_number > ${String(keep)}::bigint`;
          await replay(sql);
        }
        await applyAll(sql, await addEvents(sql, events));
        await setPosition(sql, next, head);
      }),

    /** Throws the old copy away and writes a new one. Visitors see the old one until all is done.
     * @param {{ next: Position, head: bigint, events: ChainEvent[] }} copy */
    replace: ({ next, head, events }) =>
      db.tx(async (sql) => {
        await sql`SELECT pg_advisory_xact_lock(${LOCK})`;
        await sql`DELETE FROM chain_events`;
        await clearTables(sql);
        await applyAll(sql, await addEvents(sql, events));
        await sql`DELETE FROM indexer_state`;
        await setPosition(sql, next, head);
      }),

    /** Blocks with events, newest first. @param {bigint} below @returns {Promise<Position[]>} */
    async blocksBelow(below) {
      const rows = await db.sql`
        SELECT DISTINCT block_number, block_hash FROM chain_events
        WHERE chain_id = ${chainId} AND block_number < ${String(below)}::bigint
        ORDER BY block_number DESC LIMIT 50`;
      return rows.map((row) => ({ block: BigInt(row.block_number), hash: row.block_hash }));
    },

    /** Once for each day. @param {string} day @param {{ totalAssets: bigint, principal: bigint, utilizationBps: number, sharePrice: bigint }} pool */
    addDay: (day, { totalAssets, principal, utilizationBps, sharePrice }) => db.sql`
      INSERT INTO pool_daily (day, total_assets, principal, utilization_bps, share_price)
      VALUES (${day}, ${String(totalAssets)}, ${String(principal)}, ${utilizationBps},
        ${String(sharePrice)})
      ON CONFLICT (day) DO NOTHING`,
  };
}
/** @typedef {ReturnType<typeof createStore>} Store */
