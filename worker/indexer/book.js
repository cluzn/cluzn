// What each event of the contracts means for our tables. No database and no chain in here: the same
// events always give the same rows, so everything can be built again.
import { MIN_HELD, recordDefault, recordRepayment } from '../../src/domain/score.js';

const KINDS = {
  CluznStarter: 'starter',
  CluznInvite: 'invite',
  CluznSeats: 'seat',
  CluznCollateral: 'collateral',
};

/** @typedef {import('./events.js').ChainEvent} ChainEvent */
/** @typedef {Record<string, any>} Row as it stands in the database */
/** @typedef {'agents' | 'lines' | 'scores' | 'gpu_models' | 'compute_orders' | 'compute_jobs'} Table */

/** @param {string} seconds */
const toTime = (seconds) => new Date(Number(seconds) * 1000).toISOString();
/** @param {unknown} a @param {unknown} b */
const plus = (a, b) => String(BigInt(String(a)) + BigInt(String(b)));
/** @param {unknown} a @param {unknown} b */
const minus = (a, b) => String(BigInt(String(a)) - BigInt(String(b)));

/** @param {{ nameOf: (address: string) => string | null }} contracts */
export function createBook({ nameOf }) {
  /** @type {Record<Table, Map<string, Row>>} */
  const tables = {
    agents: new Map(),
    lines: new Map(),
    scores: new Map(),
    gpu_models: new Map(),
    compute_orders: new Map(),
    compute_jobs: new Map(),
  };
  /** @type {Row[]} */
  const repayments = [];
  /** @type {Row[]} */
  const prices = [];

  /** @param {Table} table @param {string} id @param {Row} row */
  const put = (table, id, row) => tables[table].set(id, row);
  /** @param {Table} table @param {string} id @param {ChainEvent} event */
  const get = (table, id, event) => {
    const row = tables[table].get(id);
    if (!row) {
      throw new Error(
        `${event.name} in block ${event.block} needs row ${id} of ${table}, which is missing. Run npm run indexer:rebuild`,
      );
    }
    return row;
  };
  /** @param {Table} table @param {string} id @param {ChainEvent} event @param {Row} changes */
  const change = (table, id, event, changes) =>
    put(table, id, {
      ...get(table, id, event),
      ...changes,
      updated_block: String(event.block),
    });

  /** @param {ChainEvent} event @param {(record: import('../../src/domain/score.js').ScoreRecord) => import('../../src/domain/score.js').ScoreRecord} next */
  const score = (event, next) => {
    const { agentId, score: value } = event.args;
    const old = tables.scores.get(agentId);
    const record = next({
      repaid: old?.repaid ?? 0,
      late: old?.late ?? 0,
      defaults: old?.defaults ?? 0,
      streak: old?.streak ?? 0,
      volume: BigInt(old?.volume ?? 0),
    });
    put('scores', agentId, {
      agent_id: agentId,
      ...record,
      volume: String(record.volume),
      // The contract says the score with every change. It is never worked out a second time here.
      score: Number(value),
      updated_block: String(event.block),
    });
  };

  /** @type {Record<string, (args: Record<string, any>, event: ChainEvent) => void>} */
  const rules = {
    'CluznRegistry.AgentRegistered': ({ agentId, owner, wallet, name, metadataURI }, event) =>
      put('agents', agentId, {
        agent_id: agentId,
        owner,
        wallet,
        name,
        metadata_uri: metadataURI,
        active: true,
        blocked: false,
        created_at: event.time,
        updated_block: String(event.block),
      }),
    'CluznRegistry.WalletChanged': ({ agentId, wallet }, event) =>
      change('agents', agentId, event, { wallet }),
    'CluznRegistry.OwnerChanged': ({ agentId, owner }, event) =>
      change('agents', agentId, event, { owner }),
    'CluznRegistry.ProfileChanged': ({ agentId, name, metadataURI, active }, event) =>
      change('agents', agentId, event, { name, metadata_uri: metadataURI, active }),
    'CluznRegistry.BlockedSet': ({ agentId, blocked }, event) =>
      change('agents', agentId, event, { blocked }),

    'CluznPool.LineOpened': ({ lineId, agentId, backer, limit, feeBps, term }, event) => {
      const kind = KINDS[/** @type {keyof typeof KINDS} */ (nameOf(backer))];
      if (!kind) throw new Error(`Line ${lineId} was opened by ${backer}, which is not known here`);
      put('lines', lineId, {
        line_id: lineId,
        agent_id: agentId,
        backer,
        kind,
        status: 'open',
        limit_amount: limit,
        fee_bps: Number(feeBps),
        term_seconds: term,
        principal: '0',
        fee: '0',
        drawn: '0',
        drawn_at: null,
        due_at: null,
        updated_block: String(event.block),
      });
    },
    'CluznPool.LineClosed': ({ lineId }, event) =>
      change('lines', lineId, event, { status: 'closed' }),
    'CluznPool.Drawn': ({ lineId, amount, fee, dueAt }, event) =>
      change('lines', lineId, event, {
        status: 'drawn',
        principal: amount,
        fee,
        drawn: amount,
        drawn_at: event.time,
        due_at: toTime(dueAt),
      }),
    'CluznPool.Repaid': ({ lineId, agentId, payer, amount, remaining }, event) => {
      const line = get('lines', lineId, event);
      // The contract takes the fee first.
      const toFee = BigInt(amount) < BigInt(line.fee) ? amount : line.fee;
      change('lines', lineId, event, {
        fee: minus(line.fee, toFee),
        principal: minus(line.principal, minus(amount, toFee)),
      });
      repayments.push({
        tx_hash: event.txHash,
        log_index: event.logIndex,
        line_id: lineId,
        agent_id: agentId,
        payer,
        amount,
        remaining,
        block_time: event.time,
      });
    },
    'CluznPool.LoanCleared': ({ lineId }, event) =>
      change('lines', lineId, event, { status: 'open' }),
    'CluznPool.Defaulted': ({ lineId }, event) =>
      change('lines', lineId, event, { status: 'defaulted', principal: '0', fee: '0' }),

    'CluznScore.RepaymentRecorded': ({ principal, onTime, counted }, event) =>
      score(event, (record) =>
        recordRepayment(record, {
          principal: BigInt(principal),
          // How long it was held is not in the event, only whether that was enough.
          heldFor: counted ? MIN_HELD : 0,
          onTime,
        }),
      ),
    'CluznScore.DefaultRecorded': (_args, event) => score(event, recordDefault),

    'CluznCompute.GpuSet': ({ gpuId, name, pricePerHour, enabled }, event) => {
      const old = tables.gpu_models.get(gpuId);
      put('gpu_models', gpuId, {
        gpu_id: gpuId,
        name,
        price_per_hour: pricePerHour,
        enabled,
        updated_at: event.time,
        updated_block: String(event.block),
      });
      if (old && String(old.price_per_hour) === pricePerHour) return;
      prices.push({
        gpu_id: gpuId,
        block_number: String(event.block),
        log_index: event.logIndex,
        price_per_hour: pricePerHour,
        changed_at: event.time,
      });
    },
    'CluznCompute.Bought': (args, event) =>
      put('compute_orders', args.orderId, {
        order_id: args.orderId,
        buyer: args.buyer,
        gpu_id: args.gpuId,
        status: 'open',
        minutes_total: args.minutes_,
        minutes_used: '0',
        minutes_in_jobs: '0',
        paid: args.paid,
        released: '0',
        expires_at: toTime(args.expiresAt),
        updated_block: String(event.block),
      }),
    'CluznCompute.Refunded': ({ orderId }, event) =>
      change('compute_orders', orderId, event, {
        status: 'closed',
        released: get('compute_orders', orderId, event).paid,
      }),
    'CluznCompute.JobRequested': ({ jobId, orderId, minutes_, specHash }, event) => {
      put('compute_jobs', jobId, {
        job_id: jobId,
        order_id: orderId,
        spec_hash: specHash,
        status: 'requested',
        minutes_held: minutes_,
        minutes_used: '0',
        requested_at: event.time,
        started_at: null,
        settled_at: null,
        updated_block: String(event.block),
      });
      const { minutes_in_jobs: held } = get('compute_orders', orderId, event);
      change('compute_orders', orderId, event, { minutes_in_jobs: plus(held, minutes_) });
    },
    'CluznCompute.JobStarted': ({ jobId }, event) =>
      change('compute_jobs', jobId, event, { status: 'running', started_at: event.time }),
    'CluznCompute.JobSettled': ({ jobId, orderId, minutesUsed, earned }, event) => {
      const order = get('compute_orders', orderId, event);
      const job = get('compute_jobs', jobId, event);
      change('compute_jobs', jobId, event, {
        status: 'settled',
        minutes_used: minutesUsed,
        settled_at: event.time,
      });
      change('compute_orders', orderId, event, {
        minutes_in_jobs: minus(order.minutes_in_jobs, job.minutes_held),
        minutes_used: plus(order.minutes_used, minutesUsed),
        released: plus(order.released, earned),
      });
    },
    'CluznCompute.JobCancelled': ({ jobId, orderId }, event) => {
      const order = get('compute_orders', orderId, event);
      const job = get('compute_jobs', jobId, event);
      change('compute_jobs', jobId, event, { status: 'cancelled' });
      change('compute_orders', orderId, event, {
        minutes_in_jobs: minus(order.minutes_in_jobs, job.minutes_held),
      });
    },
  };

  return {
    tables,
    repayments,
    prices,
    /** Events have to come in the order of the chain. @param {ChainEvent} event */
    apply: (event) => rules[`${event.source}.${event.name}`]?.(event.args, event),
  };
}
/** @typedef {ReturnType<typeof createBook>} Book */
