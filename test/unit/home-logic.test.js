import { describe, expect, it, vi } from 'vitest';
import { bladeFacets, toneOf } from '../../src/pages/home/blades.js';
import { describeEvent } from '../../src/pages/home/events.js';
import { describeFacts, readFacts } from '../../src/pages/home/facts.js';
import { frameWatch } from '../../src/pages/home/frame-watch.js';
import { statementAt } from '../../src/pages/home/paper.js';
import { particlesFor, placeEmblem } from '../../src/pages/home/place.js';
import { MISSED, PHASES, dotState, phaseAt, routeDots } from '../../src/pages/home/route.js';
import { readEvents } from '../../src/pages/home/strip.js';

const HASH = `0x${'ab'.repeat(32)}`;

describe('place of the emblem', () => {
  it('stays beside the words and inside the hero on wide screens', () => {
    for (let width = 900; width <= 2560; width += 20) {
      for (const height of [640, 768, 900, 1100]) {
        const right = width * 0.06 + Math.min(width * 0.44, 578);
        const { left, top, size } = placeEmblem({
          width,
          height,
          stacked: false,
          text: { right, bottom: height * 0.7 },
        });
        expect(size).toBeGreaterThan(250);
        expect(left).toBeGreaterThanOrEqual(right + 27.9);
        expect(left + size).toBeLessThanOrEqual(width);
        expect(top).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('stays under the words on narrow screens', () => {
    for (let width = 320; width < 900; width += 10) {
      const bottom = 445;
      const height = bottom + Math.max(300, 0.38 * 844);
      const { left, top, size, scale } = placeEmblem({
        width,
        height,
        stacked: true,
        text: { right: width - 20, bottom },
      });
      expect(size).toBeGreaterThan(200);
      expect(scale).toBeLessThanOrEqual(0.82);
      expect(top).toBeGreaterThanOrEqual(bottom + 27.9);
      expect(top + size).toBeLessThanOrEqual(height);
      expect(left).toBeGreaterThanOrEqual(0);
    }
  });

  it('uses fewer particles on smaller screens', () => {
    expect([1440, 1024, 390].map(particlesFor)).toEqual([400, 300, 200]);
  });
});

describe('frame watch', () => {
  /** @param {(now: number) => void} watch @param {number} from @param {number} fps @param {number} ms */
  const play = (watch, from, fps, ms) => {
    let now = from;
    for (; now < from + ms; now += 1000 / fps) watch(now);
    return now;
  };

  it('speaks up once after two slow seconds', () => {
    const slow = vi.fn();
    const watch = frameWatch(slow);
    let now = play(watch, 1000, 60, 3000);
    now = play(watch, now, 30, 1500);
    expect(slow).not.toHaveBeenCalled();
    play(watch, now, 30, 6000);
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('ignores a short dip and a hidden tab', () => {
    const slow = vi.fn();
    const watch = frameWatch(slow);
    let now = play(watch, 1000, 25, 1200);
    now = play(watch, now, 60, 1000);
    now = play(watch, now, 25, 1200);
    play(watch, now + 60_000, 25, 1200);
    expect(slow).not.toHaveBeenCalled();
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

describe('blades', () => {
  it('are three equal shapes, each a third of a turn on', () => {
    const [first, second] = [bladeFacets(0), bladeFacets(1)];
    expect(first).toHaveLength(6);
    const [cos, sin] = [Math.cos((2 * Math.PI) / 3), Math.sin((2 * Math.PI) / 3)];
    for (const [i, { points }] of first.entries()) {
      for (const [j, [x, y]] of points.entries()) {
        expect(second[i].points[j][0]).toBeCloseTo(x * cos - y * sin);
        expect(second[i].points[j][1]).toBeCloseTo(x * sin + y * cos);
      }
    }
  });

  it('are brightest towards the light', () => {
    expect(toneOf([-0.5, 0.86])).toBe(0);
    expect(toneOf([0.5, -0.86])).toBe(4);
  });
});
