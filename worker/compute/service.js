// The operator service: finds the jobs on the chain, moves them on, watches the limits, proposes prices
// and compares everything once a day.
import { randomUUID } from 'node:crypto';
import {
  addCheck,
  addMachine,
  countRented,
  findMachine,
  findSpec,
  latestCheck,
  listUnfinished,
  placeOf,
  reportWorker,
  saveMachine,
} from '../../server/repo/machines.js';
import { listProposals, propose } from '../../server/repo/prices.js';
import { findModel } from '../../src/config/gpus.js';
import { compare } from './check.js';
import { EVERY, MARGIN_BPS, REFRESH_AFTER } from './config.js';
import { createMachines } from './machines.js';
import { createManual } from './manual.js';
import { nextPrice } from './prices.js';
import { answers } from './probe.js';
import { createWatchdog } from './watchdog.js';

/** Questions to the chain at the same time. */
const WIDTH = 8;
export const SERVICE = 'compute';

/** @typedef {import('../../server/compute-chain.js').ChainJob} ChainJob */

/**
 * @param {object} parts
 * @param {import('../../server/db.js').Db} parts.db
 * @param {import('../../server/compute-chain.js').ComputeReader} parts.reader
 * @param {import('../../server/field-crypto.js').FieldCrypto} parts.crypto
 * @param {import('./provider.js').Provider | null} parts.provider null: by hand
 * @param {import('./signer.js').Signer | null} parts.signer
 * @param {typeof answers} [parts.probe]
 * @param {() => number} [parts.now]
 */
export function createComputeService({
  db,
  reader,
  crypto,
  provider,
  signer,
  probe = answers,
  now = Date.now,
}) {
  const { sql } = db;
  const holder = randomUUID();
  const manual = createManual({
    find: (jobId) => findMachine(sql, jobId),
    open: (sealed, jobId) => crypto.open(sealed, placeOf(jobId)),
  });
  const active = provider ?? manual;
  const machines = createMachines({
    store: {
      find: (jobId) => findMachine(sql, jobId),
      save: (machine) => saveMachine(sql, machine),
      spec: (hash) => findSpec(sql, hash),
      rented: (buyer, since) => countRented(sql, { buyer, since }),
    },
    readJob: reader.job,
    providers: { manual, ...(provider && { [provider.name]: provider }) },
    active: active.name,
    probe,
    seal: (value, jobId) => crypto.seal(value, placeOf(jobId)),
    signer,
    now,
  });

  /** Jobs that are not over. A job that is over never changes again. @type {Set<bigint>} */
  const open = new Set();
  let known = 0;
  let begun = false;
  let reportedAt = 0;
  let reportedBusy = false;

  /** @param {number} from @param {number} to @returns {Promise<ChainJob[]>} */
  const readJobs = async (from, to) => {
    const found = [];
    for (let start = from; start <= to; start += WIDTH) {
      const ids = Array.from({ length: Math.min(WIDTH, to - start + 1) }, (_, i) => start + i);
      found.push(...(await Promise.all(ids.map((id) => reader.job(BigInt(id))))));
    }
    return found.filter((job) => job !== null);
  };

  /** Tells the database that this worker is there. False when another one works. @param {boolean} busy */
  const report = async (busy) => {
    const pause = busy ? EVERY.reportBusy : EVERY.reportIdle;
    if (reportedBusy === busy && now() - reportedAt < pause) return true;
    const detail = {
      provider: active.name,
      automatic: active.automatic,
      signs: signer !== null,
      resting: !busy,
    };
    if (!(await reportWorker(sql, { name: SERVICE, holder, detail }))) return false;
    reportedAt = now();
    reportedBusy = busy;
    return true;
  };

  /** Writes down who bought it and what it is, when it is new. @param {bigint} id */
  const register = async (id) => {
    const job = await reader.job(id);
    const order = job && (await reader.order(job.orderId));
    if (!job || !order) return;
    const { name } = await reader.gpu(order.gpuId);
    await addMachine(sql, {
      jobId: id,
      orderId: job.orderId,
      buyer: order.buyer,
      gpuName: name,
      specHash: job.specHash,
      minutesHeld: job.minutesHeld,
      requestedAt: job.requestedAt,
    });
  };

  const tick = async () => {
    const count = await reader.jobCount();
    for (const job of await readJobs(known + 1, count)) {
      if (job.status === 'requested' || job.status === 'running') open.add(job.id);
    }
    known = count;
    if (!begun) {
      // A job can be over on the chain while its machine is not, when we were cut off in between.
      for (const { jobId } of await listUnfinished(sql)) open.add(jobId);
      begun = true;
    }
    if (!(await report(open.size > 0))) {
      console.warn('Another worker does the machines. This one waits.');
      return;
    }
    for (const id of [...open]) {
      try {
        const machine = (await findMachine(sql, id)) ?? (await register(id), true);
        const after = machine && (await machines.advance(id));
        if (after && (after.state === 'settled' || after.state === 'cancelled')) open.delete(id);
      } catch (error) {
        // One job must not keep the others waiting. It is tried again in the next round.
        console.warn(`Job ${id} waits: ${/** @type {Error} */ (error).message}`);
      }
    }
  };

  const watch = provider ? createWatchdog({ provider, readJob: reader.job, now }) : null;

  const proposePrices = async () => {
    const offers = await active.listOffers();
    const waiting = await listProposals(sql);
    const count = await reader.gpuCount();
    let made = 0;
    for (let id = 1; id <= count; id += 1) {
      const gpu = await reader.gpu(BigInt(id));
      const offer = findModel(gpu.name) && offers.find(({ gpuName }) => gpuName === gpu.name);
      if (!offer) continue;
      const proposed = nextPrice({
        offer: offer.price,
        current: gpu.price,
        updatedAt: gpu.updatedAt,
        changedAt: gpu.changedAt,
        marginBps: MARGIN_BPS,
        refreshAfter: REFRESH_AFTER,
        now: now(),
      });
      const last = waiting.find((/** @type {any} */ row) => BigInt(row.gpu_id) === gpu.id);
      const same =
        last &&
        BigInt(last.proposed_price) === proposed &&
        BigInt(last.current_price) === gpu.price;
      if (proposed === null || same) continue;
      await db.tx((inside) =>
        propose(inside, {
          gpuId: gpu.id,
          gpuName: gpu.name,
          current: gpu.price,
          proposed,
          offer: offer.price,
          provider: active.name,
          marginBps: MARGIN_BPS,
        }),
      );
      made += 1;
    }
    return made;
  };

  const check = async () => {
    const last = await latestCheck(sql);
    if (last && now() - last.at < EVERY.check - EVERY.prices) return null;
    const [found, rows, jobs] = await Promise.all([
      active.list(),
      listUnfinished(sql),
      reader.jobCount().then((count) => readJobs(1, count)),
    ]);
    const differences = compare({ machines: found, rows, jobs, automatic: active.automatic });
    await addCheck(sql, { provider: active.name, differences });
    return differences;
  };

  return { tick, watch, proposePrices, check, active };
}
