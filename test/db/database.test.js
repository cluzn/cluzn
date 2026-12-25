import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate, readMigrations } from '../../db/migrate.js';
import { audit } from '../../server/audit.js';
import { createApp } from '../../server/create-app.js';
import { compile, createDb } from '../../server/db.js';
import { createLimiter } from '../../server/limits.js';
import { latestEvents } from '../../server/repo/events.js';
import { countRequest, forgetOldWindows } from '../../server/repo/limits.js';
import { selectChain } from '../../src/config/chain.js';
import { OWNER, connect, createTestDatabase } from './setup.js';
import { fakeReader, fakeServices } from '../services.js';

const chain = selectChain('testnet');
const FOLDER = 'db/migrations';
const ALICE = `0x${'a1'.repeat(20)}`;
const BOB = `0x${'b0'.repeat(20)}`;
const hash = (/** @type {number} */ n) => `0x${n.toString(16).padStart(64, '0')}`;
const INJECTION = `'); DROP TABLE agents; --`;

describe.skipIf(!OWNER)('database', { timeout: 30_000 }, () => {
  /** @type {Awaited<ReturnType<typeof createTestDatabase>>} */
  let place;
  /** @type {Awaited<ReturnType<typeof connect>>} */
  let owner;
  /** @type {import('../../server/db.js').Db} */
  let db;
  /** @type {string[]} */
  let first;

  beforeAll(async () => {
    place = await createTestDatabase();
    first = await migrate(place.ownerUrl);
    db = createDb(await place.appUrl());
    owner = await connect(place.ownerUrl);
  }, 60_000);
  afterAll(async () => {
    await owner?.end();
    await place?.remove();
  }, 60_000);

  describe('migrations', () => {
    it('run once, and a second run changes nothing', async () => {
      expect(first).toEqual(readMigrations(FOLDER).map(({ name }) => name));
      expect(await migrate(place.ownerUrl)).toEqual([]);
    });

    it('refuse a file that was changed after it ran, and take a failed run back completely', async () => {
      const folder = mkdtempSync(join(tmpdir(), 'cluzn-'));
      try {
        cpSync(FOLDER, folder, { recursive: true });
        writeFileSync(join(folder, '9001_new.sql'), 'CREATE TABLE half (id int);');
        writeFileSync(join(folder, '9002_broken.sql'), 'CREATE TABLE half (id int);');
        await expect(migrate(place.ownerUrl, folder)).rejects.toThrow(/9002_broken.sql.*exists/);
        const { rows } = await owner.query(`SELECT to_regclass('public.half') AS half`);
        expect(rows[0].half).toBeNull();

        writeFileSync(join(folder, '0002_chain.sql'), 'SELECT 1;');
        await expect(migrate(place.ownerUrl, folder)).rejects.toThrow('0002_chain.sql was changed');
      } finally {
        rmSync(folder, { recursive: true });
      }
    });
  });

  describe('the role of the app', () => {
    const DENIED = { code: '42501' };

    it('cannot create, change or remove a table', async () => {
      const attempts = [
        db.sql`CREATE TABLE evil (id int)`,
        db.sql`DROP TABLE users`,
        db.sql`ALTER TABLE users ADD COLUMN evil int`,
        db.sql`TRUNCATE users`,
        db.sql`CREATE SCHEMA evil`,
        db.sql`SELECT * FROM schema_migrations`,
      ];
      await Promise.all(attempts.map((attempt) => expect(attempt).rejects.toMatchObject(DENIED)));
    });

    it('can add to the history, but never change it', async () => {
      await audit('key.create', {
        sql: db.sql,
        actor: ALICE,
        target: 'key 1',
        detail: { name: 'a' },
      });
      expect(await db.sql`SELECT actor, action, detail FROM audit_log`).toEqual([
        { actor: ALICE, action: 'key.create', detail: { name: 'a' } },
      ]);
      // The copy of the chain has to follow when a block is replaced. The audit log never changes.
      const allowed = { audit_log: 'INSERT,SELECT', chain_events: 'DELETE,INSERT,SELECT' };
      for (const [table, rights] of Object.entries(allowed)) {
        const { rows } = await owner.query(
          `SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) AS rights
           FROM information_schema.role_table_grants WHERE grantee = 'cluzn_app' AND table_name = $1`,
          [table],
        );
        expect(rows[0].rights).toBe(rights);
      }
      const attempts = [
        db.sql`UPDATE audit_log SET actor = 'x'`,
        db.sql`DELETE FROM audit_log`,
        db.sql`UPDATE chain_events SET name = 'x'`,
      ];
      await Promise.all(attempts.map((attempt) => expect(attempt).rejects.toMatchObject(DENIED)));
    });

    it('is the only one besides the owner with any right', async () => {
      const { rows } = await owner.query(
        `SELECT DISTINCT table_name FROM information_schema.role_table_grants
         WHERE grantee = 'PUBLIC' AND table_schema = 'public'`,
      );
      expect(rows).toEqual([]);
    });
  });

  it('refuses wrong addresses, unknown states and amounts that are not whole', async () => {
    const CHECK = { code: '23514' };
    await expect(
      db.sql`INSERT INTO users (wallet) VALUES (${ALICE.toUpperCase()})`,
    ).rejects.toMatchObject(CHECK);
    await expect(
      db.sql`INSERT INTO pool_daily VALUES ('2026-01-01', -1, 0, 0, 0)`,
    ).rejects.toMatchObject(CHECK);
    await expect(
      db.sql`INSERT INTO compute_specs (spec_hash, user_id, image, ssh_public_key)
        VALUES (${hash(1)}, gen_random_uuid(), 'x', '-----BEGIN OPENSSH PRIVATE KEY-----')`,
    ).rejects.toMatchObject(CHECK);
  });

  describe('transactions', () => {
    it('keep everything or nothing', async () => {
      await db.tx(async (sql) => {
        await sql`INSERT INTO users (wallet) VALUES (${ALICE})`;
      });
      await expect(
        db.tx(async (sql) => {
          await sql`INSERT INTO users (wallet) VALUES (${BOB})`;
          throw new Error('stop');
        }),
      ).rejects.toThrow('stop');
      expect(await db.sql`SELECT wallet FROM users`).toEqual([{ wallet: ALICE }]);
    });
  });

  describe('rate limits', () => {
    it('let exactly the allowed number through when 50 requests arrive together', async () => {
      // Two windows can touch here. The next one is far away after waiting for its start.
      const { wait } = await countRequest(db.sql, 'probe', 60);
      const seconds = wait < 20 ? 3600 : 60;
      const counts = await Promise.all(
        Array.from({ length: 50 }, () => countRequest(db.sql, 'many', seconds)),
      );
      expect(counts.map(({ count }) => count).sort((a, b) => a - b)).toEqual(
        Array.from({ length: 50 }, (_, i) => i + 1),
      );

      const limit = createLimiter({ sql: db.sql });
      const answers = await Promise.allSettled(
        Array.from({ length: 50 }, () => limit('auth', { ipHash: 'one' })),
      );
      const refused = answers.filter(({ status }) => status === 'rejected');
      expect(refused).toHaveLength(20);
      for (const { reason } of /** @type {PromiseRejectedResult[]} */ (refused)) {
        expect(reason).toMatchObject({ status: 429 });
        expect(Number(reason.headers['retry-after'])).toBeGreaterThan(0);
      }
      await expect(limit('auth', { ipHash: 'two' })).resolves.toBeUndefined();
    });

    it('forget old windows', async () => {
      await db.sql`INSERT INTO rate_limits VALUES ('old', now() - interval '2 days', 1)`;
      await forgetOldWindows(db.sql);
      expect(await db.sql`SELECT 1 FROM rate_limits WHERE bucket = 'old'`).toEqual([]);
    });
  });

  describe('public routes', () => {
    const noScore = async () => 0;
    /** @param {string} path @param {{ ip?: string, score?: (id: string) => Promise<number> }} [options] */
    const get = async (path, { ip = '203.0.113.9', score = noScore } = {}) => {
      const { handle } = createApp({
        services: fakeServices({
          db,
          chain,
          reader: fakeReader({
            head: async () => ({ block: 7n, time: new Date(0) }),
            pool: async () => null,
            score,
          }),
          deployed: score !== noScore,
          readProfile: async (uri) => (uri === '' ? null : { state: 'refused' }),
        }),
        origins: ['http://localhost:5173'],
        ipSecret: 'secret',
      });
      const response = await handle(new Request(`http://localhost${path}`), { ip });
      const isJson = response.headers.get('content-type')?.includes('json');
      const body = isJson ? await response.json() : Buffer.from(await response.arrayBuffer());
      return { status: response.status, headers: response.headers, body };
    };

    it('return empty lists and deployed: false while there is nothing', async () => {
      const [events, agents, gpus, pool, history, contracts, status] = await Promise.all(
        ['events', 'agents', 'gpus', 'pool', 'pool/history', 'contracts', 'status'].map((name) =>
          get(`/api/public/${name}`),
        ),
      );
      expect(events.body).toEqual({ deployed: false, events: [] });
      expect(agents.body).toEqual({ deployed: false, agents: [], page: 1, pageSize: 25, total: 0 });
      expect(gpus.body).toEqual({ deployed: false, gpus: [], terms: [] });
      expect(pool.body).toEqual({ deployed: false, pool: null });
      expect(history.body).toEqual({ deployed: false, days: [] });
      expect(contracts.body).toEqual({
        deployed: false,
        chain: { id: chain.id, name: chain.name },
        contracts: [],
      });
      expect(status.body).toMatchObject({
        ai: { state: 'not_started', model: null },
        operator: { state: 'not_started', seenAt: null },
        contracts: { state: 'working', list: [] },
        deployed: false,
        database: { state: expect.stringMatching(/working|slow/) },
        rpc: { state: 'working', block: '7' },
        indexer: { state: 'not_started' },
      });
      for (const { headers } of [events, agents, gpus, pool, history, contracts, status]) {
        expect(headers.get('cache-control')).toMatch(/s-maxage=\d+, stale-while-revalidate=\d+/);
      }
      expect((await get('/api/public/agents/1')).body.error.code).toBe('agent_not_found');
      // Every one of these was counted, and no address is stored.
      const buckets = await db.sql`SELECT bucket FROM rate_limits WHERE bucket LIKE 'read:%'`;
      expect(buckets).toEqual([{ bucket: expect.stringMatching(/^read:ip:[0-9a-f]{32}$/) }]);
    });

    describe('with data', () => {
      beforeAll(async () => {
        const { sql } = db;
        const at = '2026-05-01T00:00:00Z';
        await sql`INSERT INTO agents VALUES
          (1, ${ALICE}, ${ALICE}, ${INJECTION}, '', true, false, ${at}, 5),
          (2, ${BOB}, ${ALICE}, '100% sure_thing', 'https://a.example/', true, false, ${at}, 5),
          (3, ${BOB}, ${BOB}, 'Agent 2', '', false, false, ${at}, 5)`;
        await sql`INSERT INTO scores (agent_id, score, repaid, streak, volume, updated_block)
          VALUES (2, 120, 3, 2, 60000000, 5), (3, 40, 9, 1, ${2n ** 255n}, 5)`;
        await sql`UPDATE scores SET defaults = 1 WHERE agent_id = 2`;
        await sql`INSERT INTO lines (line_id, agent_id, backer, kind, status, limit_amount, fee_bps,
            term_seconds, principal, fee, drawn, drawn_at, due_at, updated_block)
          VALUES (8, 2, ${BOB}, 'invite', 'drawn', 5000000, 200, 2592000, 3000000, 60000, 5000000, ${at}, ${at}, 5)`;
        await sql`INSERT INTO repayments VALUES (${hash(3)}, 0, 8, 2, ${ALICE}, 2000000, 3060000, ${at})`;
        await sql`INSERT INTO gpu_models VALUES (1, 'H100', 2500000, true, ${at}, 5)`;
        const event = (
          /** @type {number} */ n,
          /** @type {string} */ name,
          /** @type {object} */ args,
          index = 0,
        ) =>
          sql`INSERT INTO chain_events VALUES (${chain.id}, ${hash(n)}, ${index}, ${n}, ${hash(n)}, ${at},
            ${BOB}, ${name}, ${JSON.stringify(args)}::jsonb)`;
        await Promise.all([
          event(1, 'Drawn', { lineId: '8', agentId: '2', amount: '5000000' }),
          event(2, 'Staked', { amount: '1' }),
          event(3, 'Repaid', { lineId: '8', agentId: '2', amount: '2000000' }),
          event(4, 'LineOpened', { agentId: '2', limit: '5000000' }),
          event(5, 'Bought', { minutes_: '600', paid: '12000000' }),
          event(6, 'BoughtAndBurnt', { clznBurnt: '7', usdgSpent: '1000000' }),
          event(7, 'TermSet', { termDays: '30', allowed: true, premiumBps: '0' }),
          event(8, 'TermSet', { termDays: '90', allowed: true, premiumBps: '300' }),
          event(9, 'TermSet', { termDays: '90', allowed: false, premiumBps: '300' }),
          // Less than 1 USDG, which the live strip leaves out.
          event(10, 'Drawn', { lineId: '8', agentId: '3', amount: '999999' }),
          event(11, 'Bought', { minutes_: '1', paid: '8000' }),
          event(12, 'BoughtAndBurnt', { clznBurnt: '7', usdgSpent: '999999' }),
          event(13, 'LineOpened', { lineId: '9', agentId: '3', limit: '1' }),
          // Two loans that ended. The first was too small to count.
          event(14, 'RepaymentRecorded', { agentId: '2', counted: false }),
          event(
            14,
            'LoanCleared',
            { lineId: '8', agentId: '2', principal: '900000', onTime: true },
            1,
          ),
          event(15, 'Defaulted', { lineId: '8', agentId: '2', owed: '3060000' }),
        ]);
        await sql`INSERT INTO pool_daily VALUES
          ('2026-05-01', 10, 1, 1000, 1000000), ('2026-05-02', 20, 2, 1000, 1000001)`;
        await sql`INSERT INTO indexer_state VALUES (${chain.id}, 9, ${hash(9)}, now())`;
      });

      it('sorts, pages and searches agents', async () => {
        const ids = async (/** @type {string} */ query) =>
          (await get(`/api/public/agents?${query}`)).body.agents.map(
            (/** @type {{ id: string }} */ { id }) => id,
          );
        /** @type {[string, string[]][]} */
        const expected = [
          ['', ['2', '3', '1']],
          ['sort=volume', ['3', '2', '1']],
          ['sort=newest', ['3', '2', '1']],
          [`search=0x${'A1'.repeat(20)}&sort=newest`, ['2', '1']],
          // The number of one agent, and part of the name of another.
          ['search=2', ['2', '3']],
          ['search=0%25', ['2']],
          ['search=_', ['2']],
          ['order=asc', ['1', '3', '2']],
          ['sort=newest&order=asc', ['1', '2', '3']],
          // Whoever has nothing yet comes last, in both directions.
          ['sort=debt', ['2', '1', '3']],
          ['sort=latest', ['2', '1', '3']],
          ['sort=latest&order=asc', ['2', '1', '3']],
          ['show=active', ['2', '1']],
          ['show=clean', ['3', '1']],
          ['show=line', ['2']],
          ['show=line&search=Agent', []],
        ];
        const found = await Promise.all(expected.map(([query]) => ids(query)));
        expect(found).toEqual(expected.map(([, list]) => list));
        // The rank does not depend on what is searched for. Without a score there is none.
        const all = (await get('/api/public/agents?sort=newest')).body.agents;
        expect(all.map((/** @type {any} */ { rank }) => rank)).toEqual([2, 1, null]);
        const one = (await get('/api/public/agents?search=Agent%202')).body;
        expect(one).toMatchObject({ agents: [{ id: '3', rank: 2 }], total: 1 });
        const second = (await get('/api/public/agents?page=2')).body;
        expect(second).toMatchObject({ agents: [], page: 2, total: 3 });
      });

      it('treats an attempt to inject SQL as plain text', async () => {
        const found = await get(`/api/public/agents?search=${encodeURIComponent(INJECTION)}`);
        expect(found.body.agents).toHaveLength(1);
        expect(found.body.agents[0].name).toBe(INJECTION);
        expect(await db.sql`SELECT count(*)::int AS n FROM agents`).toEqual([{ n: 3 }]);
      });

      it('shows an agent with lines and history, and loses no digit', async () => {
        const { body } = await get('/api/public/agents/2');
        expect(body.agent).toMatchObject({
          id: '2',
          score: 120,
          openDebt: '3060000',
          lastRepaidAt: '2026-05-01T00:00:00.000Z',
        });
        expect(body.lines).toMatchObject([{ id: '8', kind: 'invite', limit: '5000000' }]);
        expect(body.repayments).toMatchObject([{ txHash: hash(3), remaining: '3060000' }]);
        expect(body.more).toEqual({ lines: false, repayments: false });
        expect(body.loanCount).toBe(2);
        expect(body.loans).toMatchObject([
          { outcome: 'defaulted', amount: '3060000', counted: null, txHash: hash(15) },
          { outcome: 'on_time', amount: '900000', counted: false, lineId: '8', txHash: hash(14) },
        ]);
        const large = await get('/api/public/agents/3');
        expect(large.body.agent.record.volume).toBe(String(2n ** 255n));
      });

      it('compares the score with the contract, and lives without its answer', async () => {
        const [asked, silent] = await Promise.all([
          get('/api/public/agents/2', { score: async () => 119 }),
          get('/api/public/agents/2', { score: () => Promise.reject(new Error('silent')) }),
        ]);
        expect(asked.body.agent).toMatchObject({ score: 120, chainScore: 119 });
        expect(silent.body.agent).toMatchObject({ score: 120, chainScore: null });
      });

      it('gives the history in parts, without gaps or repeats', async () => {
        const kinds = (/** @type {any} */ { body }) =>
          body.events.map((/** @type {any} */ { kind }) => kind);
        const whole = await get('/api/public/agents/2/history');
        const all = ['defaulted', 'repaid_on_time', 'line_opened', 'loan_paid', 'loan_drawn'];
        expect(kinds(whole)).toEqual(all);
        expect(whole.body.next).toBeNull();
        expect(whole.body.events[1]).toMatchObject({ lineId: '8', amount: '900000', block: '14' });
        expect(kinds(await get('/api/public/agents/2/history?before=14-1'))).toEqual(all.slice(2));
        expect(kinds(await get('/api/public/agents/2/history?before=14-2'))).toEqual(all.slice(1));
        expect(kinds(await get('/api/public/agents/1/history'))).toEqual([]);
      });

      it('has a share image and what the owner wrote for agents that exist', async () => {
        const [image, none, profile, empty, missing] = await Promise.all(
          ['og/agent/1', 'og/agent/99', 'public/agents/2/profile', 'public/agents/1/profile']
            .concat('public/agents/99/profile')
            .map((path) => get(`/api/${path}`)),
        );
        expect(image.headers.get('content-type')).toBe('image/png');
        expect(image.headers.get('cache-control')).toContain('s-maxage');
        expect(image.body.subarray(1, 4).toString()).toBe('PNG');
        expect(none.body.error.code).toBe('agent_not_found');
        expect(profile.body).toEqual({ profile: { state: 'refused' } });
        expect(empty.body).toEqual({ profile: null });
        expect(missing.status).toBe(404);
      });

      it('gives the words for a link preview of an agent', async () => {
        const [page, none] = await Promise.all([get('/agent?id=1&utm=x'), get('/agent?id=99')]);
        expect(page.headers.get('content-type')).toContain('text/html');
        expect(page.headers.get('cache-control')).toBe('no-store');
        expect(none.status).toBe(404);
      });

      it('lists events, prices, terms and history', async () => {
        const [events, gpus, history, status] = await Promise.all(
          ['events', 'gpus', 'pool/history?days=1', 'status'].map((name) =>
            get(`/api/public/${name}`),
          ),
        );
        expect(events.body.events.map((/** @type {{ kind: string }} */ { kind }) => kind)).toEqual([
          'clzn_burned',
          'gpu_bought',
          'line_opened',
          'loan_repaid',
          'loan_drawn',
        ]);
        expect(events.body.events[1]).toMatchObject({ minutes: 600, txHash: hash(5), block: '5' });
        expect(gpus.body).toMatchObject({
          gpus: [{ id: '1', name: 'H100', pricePerHour: '2500000', enabled: true }],
          terms: [{ days: 30, premiumBps: 0 }],
        });
        expect(history.body.days).toMatchObject([{ day: '2026-05-02', sharePrice: '1000001' }]);
        expect(status.body.indexer).toMatchObject({ state: 'working', block: '9' });
      });

      it('uses the index for the live strip', async () => {
        await owner.query('SET enable_seqscan = off');
        /** @type {any} the statement of the site itself, so that both can never drift apart */
        const write = (
          /** @type {TemplateStringsArray} */ strings,
          /** @type {unknown[]} */ ...values
        ) => compile({ strings, values });
        const { text, params } = /** @type {any} */ (
          latestEvents(write, { chainId: chain.id, count: 20 })
        );
        const { rows } = await owner.query(`EXPLAIN ${text}`, params);
        const plan = rows.map((row) => row['QUERY PLAN']).join('\n');
        expect(plan).toContain('chain_events_strip');
        expect(plan).not.toContain('Sort');
      });
    });

    it('says which input is wrong', async () => {
      const wrong = async (/** @type {string} */ path) => {
        const { status, body } = await get(`/api/public/${path}`);
        expect(status).toBe(400);
        return body.error.message;
      };
      /** @type {[string, RegExp][]} */
      const expected = [
        ['agents?page=0', /^Check the query\. page: /],
        ['agents?sort=name%3Bdrop', /score.*volume/],
        ['agents?colour=red', /colour/],
        ['agents?page=1&page=2', /twice/],
        ['agents/1%20OR%201', /number of an agent/],
        ['events?x=1', /x/],
        ['agents?show=mine', /clean/],
        ['agents?order=up', /asc/],
        ['agents/1/history?before=x', /value of "next"/],
        ['agents/x/profile', /number of an agent/],
      ];
      const messages = await Promise.all(expected.map(([path]) => wrong(path)));
      for (const [i, [, message]] of expected.entries()) expect(messages[i]).toMatch(message);
    });
  });

  it('gives a clear answer when the database cannot be reached', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrong = new URL(place.ownerUrl);
    wrong.password = 'wrong-password-that-must-not-be-shown';
    const closed = createDb(wrong.href);
    for (const attempt of [closed.sql`SELECT 1`, closed.tx(async (sql) => sql`SELECT 1`)]) {
      await expect(attempt).rejects.toMatchObject({ status: 503, code: 'database_unavailable' });
    }
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('must-not-be-shown');
  });
});
