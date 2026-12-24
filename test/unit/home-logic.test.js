import { describe, expect, it } from 'vitest';
import { describeEvent } from '../../src/pages/home/events.js';
import { describeFacts, readFacts } from '../../src/pages/home/facts.js';
import { statementAt } from '../../src/pages/home/paper.js';
import { REACH, fitBetween, networkReach } from '../../src/pages/home/place.js';
import { MISSED, PHASES, dotState, phaseAt, routeDots } from '../../src/pages/home/route.js';
import { readEvents } from '../../src/pages/home/strip.js';

const HASH = `0x${'ab'.repeat(32)}`;

describe('place of a scene', () => {
  /** @param {import('../../src/pages/home/place.js').Place} place @param {number} height
   * @param {{ up: number, down: number }} reach */
  const edges = ({ center: [, y], zoom }, height, { up, down }) => {
    const middle = ((1 - y) / 2) * height;
    return [middle - up * zoom * height, middle + down * zoom * height];
  };

  it('stays between the words and the lower edge', () => {
    for (const reach of [REACH.agents, REACH.mind, networkReach(390 / 844), networkReach(1.6)]) {
      for (let height = 640; height <= 1400; height += 40) {
        for (const share of [0.45, 0.5, 0.55]) {
          const from = height * share;
          const place = fitBetween({ height, from, to: height }, reach, { most: 0.95 });
          const [top, bottom] = edges(place, height, reach);
          expect(place.zoom).toBeLessThanOrEqual(0.95);
          expect(top).toBeGreaterThanOrEqual(from - 2);
          // Below the least size it may leave the screen at the bottom, but never cover the words.
          if (place.zoom > 0.4) expect(bottom).toBeLessThanOrEqual(height + 2);
        }
      }
    }
  });

  it('is never larger than wanted, and stands in the middle of the space', () => {
    const place = fitBetween({ height: 1000, from: 0, to: 1000 }, REACH.mind, { most: 0.8 });
    const [top, bottom] = edges(place, 1000, REACH.mind);
    expect(place.zoom).toBe(0.8);
    expect(Math.abs(top - (1000 - bottom))).toBeLessThan(3);
  });
});

describe('live events', () => {
  it('says what happened', () => {
    const txHash = HASH;
    expect(describeEvent({ kind: 'loan_drawn', txHash, agentId: '7', amount: '5000000' })).toMatch(
      /^Agent 7 drew .*5/,
    );
    expect(describeEvent({ kind: 'gpu_bought', txHash, minutes: 90 })).toBe('1.5 GPU hours bought');
    expect(describeEvent({ kind: 'gpu_bought', txHash, minutes: 60 })).toBe('1 GPU hour bought');
    expect(describeEvent({ kind: 'clzn_burned', txHash, amount: `1${'0'.repeat(18)}` })).toMatch(
      /1.*burnt$/,
    );
  });

  it('leaves out what is incomplete or unknown', () => {
    const good = { kind: 'loan_repaid', txHash: HASH, agentId: '7', amount: '1' };
    const events = [
      good,
      null,
      {},
      { ...good, txHash: 'javascript:alert(1)' },
      { ...good, amount: '1.5' },
      { ...good, agentId: undefined },
      { ...good, kind: 'party' },
    ];
    const rows = readEvents({ events });
    expect(rows).toHaveLength(1);
    expect(rows[0].link).toContain(HASH);
    for (const answer of [null, undefined, {}, { events: 'x' }, []]) {
      expect(readEvents(answer)).toEqual([]);
    }
  });
});

describe('facts of the four ways', () => {
  it('writes them for people', () => {
    expect(describeFacts({ limit: 10_000_000n, feeBps: 200, term: 30 * 86_400 })).toMatchObject({
      fee: '2%, flat',
      term: '30 days',
      limit: expect.stringContaining('10'),
    });
  });

  it('knows nothing before the contracts are deployed, and refuses unknown ways', async () => {
    for (const way of ['starter', 'invite', 'seat', 'collateral']) {
      expect(await readFacts(way)).toBeNull();
    }
    await expect(readFacts('toString')).rejects.toThrow('Unknown way');
  });
});

describe('statements on the paper', () => {
  it('gives each a third of the way', () => {
    expect([0, 0.32, 0.34, 0.66, 0.67, 1].map((at) => statementAt(at, 3))).toEqual([
      0, 0, 1, 1, 2, 2,
    ]);
  });
});

describe('route of a loan', () => {
  const dots = routeDots();
  /** @param {number} phase @param {number} along */
  const lit = (phase, along) =>
    dots.filter((dot) => dotState(dot, { phase, along }) !== 'off').map((dot) => dot.phase);

  it('has dots for every phase, none on top of another', () => {
    expect(new Set(dots.map(({ phase }) => phase)).size).toBe(PHASES);
    expect(new Set(dots.map(({ x, y }) => `${x} ${y}`)).size).toBe(dots.length);
  });

  it('walks through all phases and rests at the end of each', () => {
    expect(phaseAt(0)).toEqual({ phase: 0, along: 0 });
    expect(phaseAt(0.16)).toEqual({ phase: 0, along: 1 });
    expect(phaseAt(1)).toEqual({ phase: MISSED, along: 1 });
  });

  it('fills step by step, and a repaid loan never shows the missed branch', () => {
    let before = 0;
    for (let phase = 0; phase < MISSED; phase += 1) {
      const now = lit(phase, 1);
      expect(now.length).toBeGreaterThan(before);
      expect(Math.max(...now)).toBe(phase);
      before = now.length;
    }
  });

  it('empties the backer when a loan is missed, with nothing repaid or recorded', () => {
    expect(new Set(lit(MISSED, 0.5))).toEqual(new Set([0, 1, 2, 5]));
    const held = (/** @type {number} */ along) =>
      lit(MISSED, along).filter((phase) => phase === 0).length;
    expect(held(0)).toBeGreaterThan(held(0.5));
    expect(held(1)).toBeLessThanOrEqual(1);
  });
});
