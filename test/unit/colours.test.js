import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/tokens.css', 'utf8');
/** @type {Record<string, string>} */
const colours = Object.fromEntries(
  [...css.matchAll(/--([a-z]+-?[a-z0-9]*): (#[0-9a-f]{6});/g)].map(([, name, value]) => [
    name,
    value,
  ]),
);

/** @param {string} hex */
function brightness(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const part = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** @param {string} a @param {string} b */
function contrast(a, b) {
  const [light, dark] = [brightness(a), brightness(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('contrast', () => {
  const texts = ['paper', 'paper-dim', 'gold-300', 'gold-500', 'em-300', 'warn', 'bad'];
  it.each(texts)('%s can be read on the page, on raised parts and on cards', (text) => {
    for (const ground of ['ink-950', 'ink-900', 'ink-800']) {
      expect(contrast(colours[text], colours[ground]), ground).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('dark text can be read on gold, and light text on emerald', () => {
    for (const gold of ['gold-300', 'gold-500', 'gold-700']) {
      expect(contrast(colours['gold-ink'], colours[gold]), gold).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colours.paper, colours['em-700'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colours['paper-ink'], colours.paper)).toBeGreaterThanOrEqual(4.5);
  });
});
