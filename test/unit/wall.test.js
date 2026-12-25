import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { drawAgentCard } from '../../server/og/agent-card.js';
import { canWrite, createPicture } from '../../server/og/picture.js';
import { brokenStone, cutStone, layWall } from '../../src/domain/wall.js';

const USDG = 1_000_000n;
const SIZE = { width: 400, stone: 40, gap: 5 };
/** @param {number[]} amounts @returns {import('../../src/domain/wall.js').Laid[]} */
const loans = (...amounts) =>
  amounts.map((amount) => ({ amount: BigInt(amount) * USDG, outcome: 'on_time' }));

describe('the wall', () => {
  it('grows from the bottom left, and the width follows the amount', () => {
    const { stones, rows, height } = layWall(loans(100, 50, 100, 100, 10), SIZE);
    expect(stones.map(({ x, y, width }) => [x, y, width])).toEqual([
      [0, 45, 144],
      [149, 45, 72],
      [226, 45, 144],
      [0, 0, 144],
      [149, 0, 32],
    ]);
    expect(rows).toBe(2);
    // The first row lies on the ground, and nothing lies above the top.
    expect(height).toBe(85);
  });

  it('keeps every stone inside, apart from the others, and large enough to press', () => {
    const amounts = Array.from({ length: 300 }, (_, i) => 1 + ((i * 37) % 250));
    for (const width of [280, 337, 900, 1320]) {
      const { stones, height } = layWall(loans(...amounts), { width, stone: 38, gap: 6 });
      for (const [i, stone] of stones.entries()) {
        expect(stone.x).toBeGreaterThanOrEqual(0);
        expect(stone.x + stone.width).toBeLessThanOrEqual(width);
        expect(stone.y).toBeGreaterThanOrEqual(0);
        expect(stone.y + stone.height).toBeLessThanOrEqual(height);
        expect(stone.width).toBeGreaterThanOrEqual(24);
        const next = stones[i + 1];
        if (next?.y === stone.y) expect(next.x).toBeGreaterThanOrEqual(stone.x + stone.width + 6);
      }
    }
  });

  it('can be empty, and holds amounts no float could', () => {
    expect(layWall([], SIZE)).toEqual({ stones: [], rows: 0, height: 0 });
    const { stones } = layWall(
      [
        { amount: 2n ** 255n, outcome: 'late' },
        { amount: 0n, outcome: 'defaulted' },
      ],
      SIZE,
    );
    expect(stones.map(({ width }) => width)).toEqual([144, 32]);
  });

  it('cuts every stone inside of its box, always the same way', () => {
    const box = { x: 10, y: 20, width: 32, height: 40 };
    for (let seed = 0; seed < 50; seed += 1) {
      const { outline, ...faces } = cutStone(box, seed);
      const broken = brokenStone(box, seed);
      const all = [outline, ...Object.values(faces), broken.outline, ...broken.splinters].flat();
      for (const [x, y] of all) {
        expect(x).toBeGreaterThanOrEqual(10);
        expect(x).toBeLessThanOrEqual(42);
        expect(y).toBeGreaterThanOrEqual(20);
        expect(y).toBeLessThanOrEqual(60);
      }
      expect(cutStone(box, seed)).toEqual({ outline, ...faces });
    }
  });
});

/** The pixels of a PNG without filters. @param {Buffer} png */
function readPng(png) {
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  /** @type {Buffer[]} */
  const parts = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
      parts.push(png.subarray(at + 8, at + 8 + size));
    }
    at += size + 12;
  }
  const rows = inflateSync(Buffer.concat(parts));
  return {
    width,
    height,
    /** @param {number} x @param {number} y */
    at: (x, y) => [...rows.subarray(y * (width * 3 + 1) + 1 + x * 3).subarray(0, 3)],
  };
}

describe('the share image', () => {
  const agent = { id: '7', name: 'Atlas', score: 0, repaid: 0, volume: 0n, loans: [] };

  it('is a PNG with smooth shapes', () => {
    const picture = createPicture(10, 6, [0, 0, 0]);
    picture.fill([[1, 1], [5.5, 1], [5.5, 4], [1, 4]], [200, 100, 50]); // prettier-ignore
    const png = readPng(picture.toPng());
    expect([png.width, png.height]).toEqual([10, 6]);
    expect(png.at(2, 2)).toEqual([200, 100, 50]);
    expect(png.at(5, 2)).toEqual([100, 50, 25]);
    expect(png.at(7, 2)).toEqual([0, 0, 0]);
    expect(png.at(2, 4)).toEqual([0, 0, 0]);
  });

  it('has the size that link previews ask for', () => {
    const image = drawAgentCard({ ...agent, score: 612, loans: loans(20, 5, 12) });
    expect(readPng(image)).toMatchObject({ width: 1200, height: 630 });
    expect(image.length).toBeLessThan(300_000);
  });

  it('writes any name without breaking, and the number when it has no letters for it', () => {
    const plain = drawAgentCard({ ...agent, name: 'Agent 7' });
    for (const name of ['', '   ', '日本', '🤖', '\u0000\u202E']) {
      expect(drawAgentCard({ ...agent, name }).equals(plain), JSON.stringify(name)).toBe(true);
    }
    expect(canWrite('name', '<script>alert("&\'")</script> Söhne')).toBe(true);
    for (const name of ['W'.repeat(64), 'a b '.repeat(200), '</text><script>']) {
      const png = readPng(drawAgentCard({ ...agent, name }));
      // Nothing runs over the edge.
      for (let y = 0; y < 330; y += 1) expect(png.at(1199, y)).toEqual([13, 47, 32]);
    }
  });

  it('keeps the newest rows of a wall that is too high', () => {
    const many = loans(...Array.from({ length: 120 }, () => 100));
    const png = readPng(drawAgentCard({ ...agent, loans: many }));
    // Above the sixth row there is only paper.
    for (let x = 560; x < 1128; x += 1) expect(png.at(x, 330)).toEqual([13, 47, 32]);
  });
});
