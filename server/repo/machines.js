// The rows of `machines`. Times go in and out as milliseconds, so that nobody has to compare dates.
import { part } from '../db.js';

export const STATES = /** @type {const} */ ([
  'requested',
  'provisioning',
  'ready',
  'started',
  'stopping',
  'settled',
  'failed',
  'cancelled',
]);

/** @typedef {'manual' | 'runpod' | 'vast'} ProviderName */
/**
 * @typedef {object} Machine
 * @property {bigint} jobId
 * @property {bigint} orderId
 * @property {string} buyer
 * @property {string} gpuName
 * @property {string} specHash
 * @property {number} minutesHeld
 * @property {number} requestedAt
 * @property {typeof STATES[number]} state
 * @property {ProviderName | null} provider
 * @property {string | null} providerId
 * @property {string | null} connection sealed, hex
 * @property {string | null} problem
 * @property {number | null} provisioningAt
 * @property {number | null} readyAt
 * @property {number | null} startedAt
 * @property {number | null} stopRequestedAt
 * @property {number | null} seenAt
 * @property {number | null} stoppedAt
 * @property {number | null} minutesUsed
 * @property {number} version
 * @property {number} updatedAt
 */
/** @typedef {import('../db.js').Sql} Sql */

/** Part of the seal of a connection, so that it only opens in its own row. @param {bigint} jobId */
export const placeOf = (jobId) => `machine:${jobId}`;

/** @param {any} value */
const toTime = (value) => (value === null ? null : new Date(value).getTime());
/** @param {number | null} time */
const fromTime = (time) => (time === null ? null : new Date(time).toISOString());

/** @param {any} row @returns {Machine} */
const read = (row) => ({
  jobId: BigInt(row.job_id),
  orderId: BigInt(row.order_id),
  buyer: row.buyer,
  gpuName: row.gpu_name,
  specHash: row.spec_hash,
  minutesHeld: row.minutes_held,
  requestedAt: /** @type {number} */ (toTime(row.requested_at)),
  state: row.state,
  provider: row.provider,
  providerId: row.provider_id,
  connection: row.connection,
  problem: row.problem,
  provisioningAt: toTime(row.provisioning_at),
  readyAt: toTime(row.ready_at),
  startedAt: toTime(row.started_at),
  stopRequestedAt: toTime(row.stop_requested_at),
  seenAt: toTime(row.seen_at),
  stoppedAt: toTime(row.stopped_at),
  minutesUsed: row.minutes_used,
  version: row.version,
  updatedAt: /** @type {number} */ (toTime(row.updated_at)),
});

const COLUMNS = part`
  job_id, order_id, buyer, gpu_name, spec_hash, minutes_held, requested_at, state, provider, provider_id,
  encode(connection, 'hex') AS connection, problem, provisioning_at, ready_at, started_at,
  stop_requested_at, seen_at, stopped_at, minutes_used, version, updated_at`;

/**
 * Writes down a job that was seen on the chain. Nothing happens when it is known already.
 *
 * @param {Sql} sql
 * @param {Pick<Machine, 'jobId' | 'orderId' | 'buyer' | 'gpuName' | 'specHash' | 'minutesHeld' | 'requestedAt'>} job
 */
export async function addMachine(sql, job) {
  await sql`
    INSERT INTO machines (job_id, order_id, buyer, gpu_name, spec_hash, minutes_held, requested_at)
    VALUES (${String(job.jobId)}::bigint, ${String(job.orderId)}::bigint, ${job.buyer}, ${job.gpuName},
      ${job.specHash}, ${job.minutesHeld}, ${fromTime(job.requestedAt)}::timestamptz)
    ON CONFLICT (job_id) DO NOTHING`;
}

/** @param {Sql} sql @param {bigint} jobId */
export async function findMachine(sql, jobId) {
  const [row] = await sql`SELECT ${COLUMNS} FROM machines WHERE job_id = ${String(jobId)}::bigint`;
  return row ? read(row) : null;
}

/** Everything that is not over yet, the oldest first. @param {Sql} sql */
export const listUnfinished = async (sql) =>
  (
    await sql`
      SELECT ${COLUMNS} FROM machines
      WHERE state NOT IN ('settled', 'cancelled') ORDER BY job_id`
  ).map(read);

/** @param {Sql} sql @param {number} most */
export const listFinished = async (sql, most) =>
  (
    await sql`
      SELECT ${COLUMNS} FROM machines
      WHERE state IN ('settled', 'cancelled') ORDER BY job_id DESC LIMIT ${most}`
  ).map(read);

/**
 * How many machines were rented since a time. One that the operator tries again no longer counts as failed.
 *
 * @param {Sql} sql @param {{ buyer: string, since: number }} options
 * @returns {Promise<{ preparing: number, failed: number, failedInAll: number, started: number }>}
 */
export async function countRented(sql, { buyer, since }) {
  const lost = part`started_at IS NULL AND state IN ('failed', 'cancelled') AND provisioning_at > ${fromTime(since)}::timestamptz`;
  const [row] = await sql`
    SELECT
      (count(*) FILTER (WHERE buyer = ${buyer} AND state IN ('provisioning', 'ready')))::int AS preparing,
      (count(*) FILTER (WHERE buyer = ${buyer} AND ${lost}))::int AS failed,
      (count(*) FILTER (WHERE ${lost}))::int AS "failedInAll",
      (count(*) FILTER (WHERE buyer = ${buyer} AND started_at > ${fromTime(since)}::timestamptz))::int
        AS started
    FROM machines WHERE provider <> 'manual'`;
  return row;
}

/**
 * Saves a changed row, if nobody else changed it since it was read. Null when somebody did: then it has
 * to be read again.
 *
 * @param {Sql} sql
 * @param {Machine} machine with the version it was read with
 */
export async function saveMachine(sql, machine) {
  const [row] = await sql`
    UPDATE machines SET
      state = ${machine.state}, provider = ${machine.provider}, provider_id = ${machine.providerId},
      connection = decode(${machine.connection}, 'hex'), problem = ${machine.problem},
      provisioning_at = ${fromTime(machine.provisioningAt)}::timestamptz,
      ready_at = ${fromTime(machine.readyAt)}::timestamptz,
      started_at = ${fromTime(machine.startedAt)}::timestamptz,
      stop_requested_at = ${fromTime(machine.stopRequestedAt)}::timestamptz,
      seen_at = ${fromTime(machine.seenAt)}::timestamptz,
      stopped_at = ${fromTime(machine.stoppedAt)}::timestamptz,
      minutes_used = ${machine.minutesUsed}, version = version + 1, updated_at = now()
    WHERE job_id = ${String(machine.jobId)}::bigint AND version = ${machine.version}
    RETURNING ${COLUMNS}`;
  return row ? read(row) : null;
}

/** How often a change is tried again when the worker was faster. */
const TRIES = 5;

/**
 * Changes a row from the API while the worker may be changing it too.
 *
 * @param {Sql} sql
 * @param {bigint} jobId
 * @param {(machine: Machine) => Partial<Machine>} change may throw to refuse
 * @returns {Promise<Machine | null>} null when there is no such row
 */
export async function changeMachine(sql, jobId, change) {
  for (let i = 0; i < TRIES; i += 1) {
    const machine = await findMachine(sql, jobId);
    if (!machine) return null;
    const saved = await saveMachine(sql, { ...machine, ...change(machine) });
    if (saved) return saved;
  }
  throw new Error(`The row of job ${jobId} changes too often`);
}

// --------------------------------------------------------------------------------------- specs

/**
 * @param {Sql} sql
 * @param {{ specHash: string, userId: string, image: string, sshKey: string, salt: string }} spec
 */
export async function addSpec(sql, { specHash, userId, image, sshKey, salt }) {
  await sql`
    INSERT INTO compute_specs (spec_hash, user_id, image, ssh_public_key, options)
    VALUES (${specHash}, ${userId}, ${image}, ${sshKey}, ${JSON.stringify({ salt, version: 1 })}::jsonb)
    ON CONFLICT (spec_hash) DO NOTHING`;
}

/** The settings and the wallet that saved them. @param {Sql} sql @param {string} specHash
 * @returns {Promise<{ image: string, sshKey: string, wallet: string } | null>} */
export async function findSpec(sql, specHash) {
  const [row] = await sql`
    SELECT s.image, s.ssh_public_key AS "sshKey", u.wallet
    FROM compute_specs s JOIN users u ON u.id = s.user_id WHERE s.spec_hash = ${specHash}`;
  return row ?? null;
}

// -------------------------------------------------------------------------------------- worker

/** How long a worker may be silent before another one takes over. */
const LEASE = '3 minutes';

/**
 * Tells that this worker runs. False when another one does.
 *
 * @param {Sql} sql
 * @param {{ name: string, holder: string, detail: object }} state
 */
export async function reportWorker(sql, { name, holder, detail }) {
  const rows = await sql`
    INSERT INTO worker_state (name, holder, detail)
    VALUES (${name}, ${holder}::uuid, ${JSON.stringify(detail)}::jsonb)
    ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, seen_at = now(), detail = excluded.detail
    WHERE worker_state.holder = excluded.holder
      OR worker_state.seen_at < now() - ${LEASE}::interval
      OR (worker_state.detail->>'resting')::boolean IS TRUE
    RETURNING name`;
  return rows.length === 1;
}

/** @param {Sql} sql @param {string} name @returns {Promise<{ seenAt: number, detail: any } | null>} */
export async function findWorker(sql, name) {
  const [row] = await sql`SELECT seen_at, detail FROM worker_state WHERE name = ${name}`;
  return row ? { seenAt: new Date(row.seen_at).getTime(), detail: row.detail } : null;
}

/** @param {Sql} sql @param {{ provider: string, differences: object[] }} report */
export async function addCheck(sql, { provider, differences }) {
  await sql`
    INSERT INTO machine_checks (provider, differences)
    VALUES (${provider}, ${JSON.stringify(differences)}::jsonb)`;
}

/** @param {Sql} sql @returns {Promise<{ at: number, provider: string, differences: { jobId: string | null, text: string }[] } | null>} */
export async function latestCheck(sql) {
  const [row] = await sql`
    SELECT at, provider, differences FROM machine_checks ORDER BY id DESC LIMIT 1`;
  return row ? { ...row, at: new Date(row.at).getTime() } : null;
}
