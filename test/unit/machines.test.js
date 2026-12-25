// The operator service with a provider, a chain and a database that can fail at every step.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compare } from '../../worker/compute/check.js';
import { READY_PATIENCE, START_PATIENCE } from '../../worker/compute/config.js';
import { createMachines, usedMinutes } from '../../worker/compute/machines.js';
import { nextPrice } from '../../worker/compute/prices.js';
import { Refusal } from '../../worker/compute/provider.js';
import { createWatchdog } from '../../worker/compute/watchdog.js';

const MINUTE = 60_000;
const START = 1_800_000_000_000;
const BUYER = `0x${'a1'.repeat(20)}`;
const CONNECTION = { host: '203.0.113.7', port: 22022, user: 'root' };

/** Lets one call fail, before or after it did its work. A crash after the work is the harder one. */
function createFaults() {
  /** @type {{ name: string, when: 'before' | 'after', times: number } | null} */
  let fault = null;
  const seen = new Set();
  /** @template {(...args: any[]) => Promise<any>} F @param {string} name @param {F} work @returns {F} */
  const guard = (name, work) =>
    /** @type {F} */ (
      async (...args) => {
        seen.add(name);
        const hit = fault?.name === name && fault.times > 0 ? fault : null;
        if (hit) hit.times -= 1;
        if (hit?.when === 'before') throw new Error(`${name} failed`);
        const result = await work(...args);
        if (hit) throw new Error(`${name} failed after its work`);
        return result;
      }
    );
  return {
    guard,
    seen,
    /** @param {string} name @param {'before' | 'after'} when @param {number} [times] */
    set: (name, when, times = 1) => (fault = { name, when, times }),
  };
}

/** @param {{ automatic?: boolean, signs?: boolean }} [options] */
function world({ automatic = true, signs = true } = {}) {
  const faults = createFaults();
  const { guard } = faults;
  const clock = { now: START };
  /** @type {any} */
  const job = {
    id: 1n,
    orderId: 1n,
    status: 'requested',
    minutesHeld: 60,
    minutesUsed: 0,
    requestedAt: START,
    startedAt: 0,
    specHash: '0x01',
  };
  /** @type {any} */
  let row = {
    jobId: 1n,
    orderId: 1n,
    buyer: BUYER,
    gpuName: 'RTX 4090',
    specHash: '0x01',
    minutesHeld: 60,
    requestedAt: START,
    state: 'requested',
    provider: null,
    providerId: null,
    connection: null,
    problem: null,
    provisioningAt: null,
    readyAt: null,
    startedAt: null,
    stopRequestedAt: null,
    seenAt: null,
    stoppedAt: null,
    minutesUsed: null,
    version: 1,
  };
  /** @type {{ id: string, jobId: bigint, createdAt: number, state: any }[]} */
  const rented = [];
  const everRented = { count: 0 };
  const chain = { starts: 0, settles: 0 };
  /** @type {any} */
  const spec = { image: 'ubuntu', sshKey: 'ssh-ed25519 AAAA', wallet: BUYER };
  const specs = new Map([['0x01', spec]]);
  const probe = { answer: true };
  const rentedToday = { preparing: 0, failed: 0, failedInAll: 0, started: 0 };

  /** @type {import('../../worker/compute/provider.js').Provider} */
  const provider = {
    name: automatic ? 'runpod' : 'manual',
    automatic,
    sells: (name) => name === 'RTX 4090',
    listOffers: async () => [],
    create: guard('create', async ({ jobId }) => {
      if (!automatic) return String(jobId);
      const known = rented.find((machine) => machine.jobId === jobId);
      if (known) return known.id;
      everRented.count += 1;
      const id = `pod${everRented.count}`;
      rented.push({ id, jobId, createdAt: clock.now, state: 'running' });
      return id;
    }),
    status: guard('status', async (id) => {
      if (!automatic) {
        if (row.stoppedAt !== null) return { state: /** @type {const} */ ('stopped') };
        return row.connection
          ? { state: /** @type {const} */ ('running'), connection: CONNECTION }
          : { state: /** @type {const} */ ('starting') };
      }
      const found = rented.find((machine) => machine.id === id);
      return found ? { state: found.state, connection: CONNECTION } : { state: 'gone' };
    }),
    stop: guard('stop', async (id) => {
      const at = rented.findIndex((machine) => machine.id === id);
      if (at >= 0) rented.splice(at, 1);
    }),
    list: guard('list', async () =>
      rented.map(({ id, jobId, createdAt }) => ({ id, jobId, createdAt })),
    ),
  };

  const signer = {
    start: guard('start', async () => {
      if (job.status !== 'requested') throw new Error('WrongStatus');
      chain.starts += 1;
      Object.assign(job, { status: 'running', startedAt: clock.now });
    }),
    settle: guard('settle', async (/** @type {bigint} */ _id, /** @type {number} */ minutes) => {
      if (job.status !== 'running') throw new Error('WrongStatus');
      const elapsed = Math.ceil((clock.now - job.startedAt) / MINUTE);
      if (minutes > job.minutesHeld || minutes > elapsed) throw new Error('TooManyMinutes');
      if (rented.length > 0) throw new Error('Settled while the machine still runs');
      chain.settles += 1;
      Object.assign(job, { status: 'settled', minutesUsed: minutes });
    }),
  };
  const machines = createMachines({
    store: {
      find: guard('find', async () => ({ ...row })),
      save: guard('save', async (next) => {
        if (next.version !== row.version) return null;
        row = { ...next, version: next.version + 1 };
        return { ...row };
      }),
      spec: guard('spec', async (hash) => specs.get(hash) ?? null),
      rented: async () => ({ ...rentedToday }),
    },
    readJob: guard('readJob', async () => ({ ...job })),
    providers: { [provider.name]: provider },
    active: provider.name,
    probe: async () => probe.answer,
    seal: () => 'aa',
    signer: signs ? signer : null,
    now: () => clock.now,
  });
  return {
    faults,
    clock,
    job,
    rented,
    everRented,
    chain,
    specs,
    probe,
    rentedToday,
    provider,
    signer,
    row: () => row,
    /** @param {object} change */
    change: (change) => (row = { ...row, ...change, version: row.version + 1 }),
    advance: () => machines.advance(1n),
    /** Like the worker: whatever goes wrong, it tries again. @param {number} [rounds] */
    async go(rounds = 4) {
      for (let i = 0; i < rounds; i += 1) {
        await machines.advance(1n).catch(() => {});
        clock.now += 15_000;
      }
      return row;
    },
  };
}

/** @param {ReturnType<typeof world>} w */
async function wholeLife(w) {
  await w.go(8);
  w.change({ stopRequestedAt: w.clock.now });
  await w.go(8);
}

describe('minutes', () => {
  it('are rounded up, and never more than were held or have passed', () => {
    const used = (/** @type {number} */ time) =>
      usedMinutes({ startedAt: START, stoppedAt: START + time, held: 60 });
    expect([0, 1, MINUTE, MINUTE + 1, 59.5 * MINUTE, 500 * MINUTE].map(used)).toEqual([
      0, 1, 1, 2, 60, 60,
    ]);
    expect(used(-5)).toBe(0);
  });
});

describe('a machine', () => {
  it('is rented, started, stopped and settled', async () => {
    const w = world();
    expect(await w.go(1)).toMatchObject({ state: 'started', providerId: 'pod1' });
    expect(w.chain).toEqual({ starts: 1, settles: 0 });
    w.clock.now = START + 10 * MINUTE + 1;
    w.change({ stopRequestedAt: w.clock.now });
    expect(await w.go(1)).toMatchObject({
      state: 'settled',
      minutesUsed: 11,
      connection: null,
    });
    expect(w.job).toMatchObject({ status: 'settled', minutesUsed: 11 });
    expect(w.rented).toEqual([]);
  });

  it('stops at its limit', async () => {
    const w = world();
    await w.go(1);
    w.clock.now = START + 60 * MINUTE;
    expect(await w.go(1)).toMatchObject({ state: 'settled', minutesUsed: 60 });
  });

  it('is only started on the chain once it really answers', async () => {
    const w = world();
    w.probe.answer = false;
    expect(await w.go(10)).toMatchObject({ state: 'provisioning' });
    expect(w.chain.starts).toBe(0);
    w.probe.answer = true;
    expect(await w.go(1)).toMatchObject({ state: 'started' });
  });

  it('that never answers is given back, and nothing is charged', async () => {
    const w = world();
    w.probe.answer = false;
    await w.go(1);
    w.clock.now += START_PATIENCE;
    expect(await w.go(1)).toMatchObject({
      state: 'failed',
      problem: expect.stringContaining('did not answer'),
    });
    expect([w.rented.length, w.chain.starts, w.job.status]).toEqual([0, 0, 'requested']);
  });

  it('that ended by itself is charged until it was last seen', async () => {
    const w = world();
    await w.go(1);
    w.clock.now = START + 5 * MINUTE;
    await w.go(1);
    w.clock.now = START + 30 * MINUTE;
    w.rented.length = 0;
    expect(await w.go(1)).toMatchObject({
      state: 'settled',
      minutesUsed: 5,
      problem: expect.stringContaining('by itself'),
    });
  });

  it.each([
    ['nobody saved settings', (/** @type {any} */ w) => w.specs.clear()],
    [
      'the settings are of another wallet',
      (/** @type {any} */ w) => (w.specs.get('0x01').wallet = `0x${'b0'.repeat(20)}`),
    ],
    ['the model is not sold', (/** @type {any} */ w) => w.change({ gpuName: 'H100 SXM' })],
    [
      'the provider says no',
      (/** @type {any} */ w) => {
        w.provider.create = async () => {
          throw new Refusal('No RTX 4090 is free.');
        };
      },
    ],
  ])('is not made when %s, and the buyer sees why', async (_, prepare) => {
    const w = world();
    prepare(w);
    expect(await w.go(3)).toMatchObject({ state: 'failed', problem: expect.stringMatching(/\w+/) });
    expect([w.everRented.count, w.chain.starts, w.job.status]).toEqual([0, 0, 'requested']);
  });

  it('is given back when the buyer cancels, at every point before the start', async () => {
    for (const rounds of [0, 1]) {
      const w = world({ signs: false });
      await w.go(rounds);
      w.job.status = 'cancelled';
      expect(await w.go(2)).toMatchObject({ state: 'cancelled', connection: null });
      expect(w.rented).toEqual([]);
    }
  });
});

describe('a buyer who never pays', () => {
  it('gets no more machines after three that did not start', async () => {
    const w = world();
    w.rentedToday.failed = 3;
    expect(await w.go()).toMatchObject({ state: 'failed', provider: null });
    expect(w.row().problem).toMatch(/^3 machines of this wallet/);
    expect(w.everRented.count).toBe(0);
  });

  it('waits behind their own machines, and starts once there is room', async () => {
    const w = world();
    w.rentedToday.preparing = 2;
    expect(await w.go()).toMatchObject({ state: 'requested', provider: null });
    const { version } = w.row();
    await w.go();
    expect(w.row().version).toBe(version);
    w.rentedToday.preparing = 1;
    expect(await w.go()).toMatchObject({ state: 'started', problem: null });
  });

  it('cannot go on with new wallets, or with many short jobs', async () => {
    for (const limit of [{ failedInAll: 20 }, { started: 24 }]) {
      const w = world();
      Object.assign(w.rentedToday, limit);
      expect(await w.go()).toMatchObject({ state: 'requested', problem: expect.any(String) });
      expect(w.everRented.count).toBe(0);
    }
  });

  it('is not held up when the operator rents by hand', async () => {
    const w = world({ automatic: false, signs: false });
    Object.assign(w.rentedToday, { preparing: 9, failed: 9, failedInAll: 99, started: 99 });
    expect(await w.go()).toMatchObject({ state: 'provisioning' });
  });
});

describe('without a key', () => {
  it('waits for the operator to sign the start and the end', async () => {
    const w = world({ signs: false });
    expect(await w.go(3)).toMatchObject({ state: 'ready' });
    await w.signer.start();
    expect(await w.go(1)).toMatchObject({ state: 'started' });
    w.change({ stopRequestedAt: w.clock.now });
    expect(await w.go(1)).toMatchObject({ state: 'stopping', stoppedAt: expect.any(Number) });
    expect(w.rented).toEqual([]);
    const { minutesUsed } = w.row();
    await w.signer.settle(1n, minutesUsed);
    expect(await w.go(1)).toMatchObject({ state: 'settled', minutesUsed });
  });

  it('gives a machine back that nobody starts', async () => {
    const w = world({ signs: false });
    await w.go(1);
    w.clock.now += READY_PATIENCE;
    expect(await w.go(2)).toMatchObject({ state: 'failed' });
    expect(w.rented).toEqual([]);
  });

  it('goes back when the machine stops answering before the start', async () => {
    const w = world({ signs: false });
    await w.go(1);
    w.probe.answer = false;
    expect(await w.go(1)).toMatchObject({ state: 'provisioning', readyAt: null });
  });
});

describe('by hand', () => {
  it('waits for the connection, and settles only after the operator stopped the machine', async () => {
    const w = world({ automatic: false });
    // Nobody can be held to half an hour.
    w.clock.now += 5 * 60 * MINUTE;
    expect(await w.go(3)).toMatchObject({ state: 'provisioning' });
    w.change({ connection: 'aa' });
    expect(await w.go(1)).toMatchObject({ state: 'started' });
    w.clock.now += 3 * MINUTE;
    w.change({ stopRequestedAt: w.clock.now });
    expect(await w.go(3)).toMatchObject({ state: 'stopping' });
    expect(w.chain.settles).toBe(0);
    // The operator needed twenty minutes. The buyer does not pay for them.
    w.clock.now += 20 * MINUTE;
    w.change({ stoppedAt: w.clock.now });
    expect(await w.go(1)).toMatchObject({ state: 'settled', minutesUsed: 4 });
  });
});

describe('a failure', () => {
  const steps = ['find', 'save', 'spec', 'readJob', 'create', 'status', 'stop', 'start', 'settle'];

  it('can be tried at each of these steps', async () => {
    const w = world();
    await wholeLife(w);
    expect([...w.faults.seen].sort()).toEqual([...steps].sort());
  });

  // Once is a lost answer, three times is a while without a network.
  describe.each(steps)('of "%s"', (name) => {
    it.each(
      /** @type {const} */ ([
        ['before', 1],
        ['after', 1],
        ['before', 3],
        ['after', 3],
      ]),
    )('%s its work, %i times, changes nothing in the end', async (when, times) => {
      const w = world();
      w.faults.set(name, when, times);
      await wholeLife(w);
      expect(w.row().state).toBe('settled');
      expect(w.chain).toEqual({ starts: 1, settles: 1 });
      expect(w.everRented.count).toBe(1);
      expect(w.rented).toEqual([]);
      expect(w.job.minutesUsed).toBe(w.row().minutesUsed);
    });
  });

  it('while renting and giving up leaves no machine behind', async () => {
    const w = world();
    w.faults.set('create', 'after', 1);
    await w.go(1);
    expect(w.rented).toHaveLength(1);
    w.clock.now += START_PATIENCE + 1;
    expect(await w.go(2)).toMatchObject({ state: 'failed' });
    expect(w.rented).toEqual([]);
  });

  it('never settles twice, also with two workers at once', async () => {
    const w = world();
    await w.go(1);
    w.change({ stopRequestedAt: w.clock.now });
    await Promise.allSettled([w.advance(), w.advance(), w.advance()]);
    await w.go(3);
    expect(w.chain).toEqual({ starts: 1, settles: 1 });
    expect(w.row().state).toBe('settled');
  });
});

describe('the watchdog', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
  /** @param {ReturnType<typeof world>} w */
  const dogOf = (w, readJob = async () => ({ ...w.job })) =>
    createWatchdog({ provider: w.provider, readJob, now: () => w.clock.now });

  it('stops a machine at its limit without the database', async () => {
    const w = world();
    await w.go(1);
    w.faults.set('find', 'before', 999);
    const watch = dogOf(w);
    expect(await watch()).toEqual([]);
    w.clock.now = START + 60 * MINUTE;
    expect(await watch()).toEqual([1n]);
    expect(w.rented).toEqual([]);
  });

  it('remembers the limit when the chain is down too', async () => {
    const w = world();
    await w.go(1);
    let down = false;
    const watch = dogOf(w, async () => {
      if (down) throw new Error('no answer');
      return { ...w.job };
    });
    await watch();
    down = true;
    expect(await watch()).toEqual([]);
    w.clock.now = START + 60 * MINUTE;
    expect(await watch()).toEqual([1n]);
  });

  it('stops what belongs to a job that is over, and what was never started', async () => {
    const w = world({ signs: false });
    await w.go(1);
    const watch = dogOf(w);
    expect(await watch()).toEqual([]);
    w.clock.now += START_PATIENCE + READY_PATIENCE;
    expect(await watch()).toEqual([1n]);
    const other = world({ signs: false });
    await other.go(1);
    other.job.status = 'cancelled';
    expect(await dogOf(other)()).toEqual([1n]);
  });

  it('goes on with the others when one cannot be stopped', async () => {
    const w = world();
    await w.go(1);
    w.rented.push({ id: 'pod9', jobId: 9n, createdAt: START, state: 'running' });
    w.clock.now = START + 60 * MINUTE;
    w.faults.set('stop', 'before');
    expect(await dogOf(w)()).toEqual([9n]);
  });
});

describe('the daily check', () => {
  const job = /** @type {any} */ ({ id: 1n, status: 'running' });
  const row = /** @type {any} */ ({ jobId: 1n, state: 'started' });
  const machine = { id: 'pod1', jobId: 1n };
  it('says nothing when all three agree', () => {
    expect(compare({ machines: [machine], rows: [row], jobs: [job], automatic: true })).toEqual([]);
    expect(compare({ machines: [], rows: [row], jobs: [job], automatic: false })).toEqual([]);
  });
  it('finds every kind of difference', () => {
    const texts = (/** @type {any} */ found) =>
      compare({ machines: [], rows: [], jobs: [], automatic: true, ...found }).map(
        ({ text }) => text,
      );
    expect(texts({ machines: [machine] })).toEqual([expect.stringContaining('not on the chain')]);
    expect(texts({ jobs: [job] })).toEqual([expect.stringContaining('not in the database')]);
    expect(texts({ rows: [row], jobs: [job] })).toEqual([expect.stringContaining('no machine')]);
    const settled = { ...job, status: 'settled' };
    expect(texts({ machines: [machine], jobs: [settled] })).toEqual([
      expect.stringContaining('still runs'),
    ]);
    const two = [machine, { id: 'pod2', jobId: 1n }];
    expect(texts({ machines: two, rows: [row], jobs: [job] })).toEqual([
      expect.stringContaining('second one'),
    ]);
  });
});

describe('a proposed price', () => {
  const HOUR = 60 * MINUTE;
  const facts = {
    offer: 400_000n,
    current: 480_000n,
    updatedAt: START,
    changedAt: START,
    marginBps: 2_000,
    refreshAfter: 18 * HOUR,
    now: START + 2 * HOUR,
  };
  it('is the offer plus the margin, rounded up', () => {
    expect(nextPrice({ ...facts, offer: 410_001n })).toBe(492_002n);
  });
  it('stays within a quarter of the old one', () => {
    expect(nextPrice({ ...facts, offer: 9_000_000n })).toBe(600_000n);
    expect(nextPrice({ ...facts, offer: 1n })).toBe(360_000n);
  });
  it('waits an hour after a change, and repeats an old price before it runs out', () => {
    expect(nextPrice({ ...facts, offer: 410_001n, now: START + HOUR - 1 })).toBeNull();
    expect(nextPrice(facts)).toBeNull();
    expect(nextPrice({ ...facts, now: START + 19 * HOUR })).toBe(480_000n);
  });
});
