// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { barChart, share, sparkline } from '../../src/ui/chart.js';
import { litDots, meter } from '../../src/ui/meter.js';
import { sortRows } from '../../src/ui/sort.js';
import { table } from '../../src/ui/table.js';

afterEach(() => document.body.replaceChildren());

describe('sortRows', () => {
  const identity = (/** @type {any} */ value) => value;

  it('sorts BigInt without losing digits', () => {
    const large = [9_007_199_254_740_993n, 9_007_199_254_740_992n, 9_007_199_254_740_994n];
    expect(sortRows(large, identity, 'ascending')).toEqual([large[1], large[0], large[2]]);
  });

  it('sorts names the way people do', () => {
    const names = ['agent 10', 'Birch', 'agent 9', 'atlas'];
    expect(sortRows(names, identity, 'ascending')).toEqual([
      'agent 9',
      'agent 10',
      'atlas',
      'Birch',
    ]);
  });

  it('keeps unknown values at the end in both directions', () => {
    const values = [null, 2, undefined, 3, 1];
    expect(sortRows(values, identity, 'ascending').slice(0, 3)).toEqual([1, 2, 3]);
    expect(sortRows(values, identity, 'descending').slice(0, 3)).toEqual([3, 2, 1]);
  });

  it('keeps the order of equal rows and leaves the original alone', () => {
    const rows = ['b1', 'a1', 'b2', 'a2'];
    const byLetter = (/** @type {string} */ row) => row[0];
    expect(sortRows(rows, byLetter, 'ascending')).toEqual(['a1', 'a2', 'b1', 'b2']);
    expect(sortRows(rows, byLetter, 'descending')).toEqual(['b1', 'b2', 'a1', 'a2']);
    expect(rows).toEqual(['b1', 'a1', 'b2', 'a2']);
  });
});

describe('table', () => {
  function setup() {
    const rows = [
      { id: 1, name: 'Birch', debt: 5n },
      { id: 2, name: 'Atlas', debt: null },
      { id: 3, name: 'Cobalt', debt: 12n },
    ];
    const lines = table({
      caption: 'Lines',
      rows,
      href: (row) => `/agent?id=${row.id}`,
      empty: document.createTextNode('No lines yet'),
      columns: [
        { key: 'name', label: 'Agent', cell: (row) => row.name, sortBy: (row) => row.name },
        {
          key: 'debt',
          label: 'Debt',
          cell: (row) => String(row.debt ?? '–'),
          sortBy: (row) => row.debt,
          numeric: true,
        },
        { key: 'note', label: 'Note', cell: () => 'x' },
      ],
    });
    document.body.append(lines.element);
    const names = () =>
      [...lines.element.querySelectorAll('tbody th')].map((cell) => cell.textContent);
    const heads = [...lines.element.querySelectorAll('thead th')];
    const sort = () => heads.map((head) => head.getAttribute('aria-sort'));
    return { lines, names, heads, sort };
  }

  it('sorts when a heading is pressed and says so', () => {
    const { names, heads, sort } = setup();
    expect(names()).toEqual(['Birch', 'Atlas', 'Cobalt']);
    expect(sort()).toEqual(['none', 'none', null]);

    heads[0].querySelector('button')?.click();
    expect(names()).toEqual(['Atlas', 'Birch', 'Cobalt']);
    expect(sort()).toEqual(['ascending', 'none', null]);
    heads[0].querySelector('button')?.click();
    expect(names()).toEqual(['Cobalt', 'Birch', 'Atlas']);
    expect(sort()).toEqual(['descending', 'none', null]);

    // Numbers start with the largest.
    heads[1].querySelector('button')?.click();
    expect(names()).toEqual(['Cobalt', 'Birch', 'Atlas']);
    expect(sort()).toEqual(['none', 'descending', null]);
    heads[1].querySelector('button')?.click();
    expect(names()).toEqual(['Birch', 'Cobalt', 'Atlas']);
  });

  it('keeps the order when new rows arrive', () => {
    const { lines, names, heads } = setup();
    heads[0].querySelector('button')?.click();
    lines.update({
      rows: [
        { id: 9, name: 'Zinc', debt: 1n },
        { id: 8, name: 'Amber', debt: 1n },
      ],
    });
    expect(names()).toEqual(['Amber', 'Zinc']);
  });

  it('has one real link per row, and a press anywhere on the row follows it once', () => {
    const { lines } = setup();
    const row = /** @type {HTMLElement} */ (lines.element.querySelector('tbody tr'));
    const link = /** @type {HTMLElement} */ (row.querySelector('a'));
    expect(row.querySelectorAll('a')).toHaveLength(1);
    expect(link.getAttribute('href')).toBe('/agent?id=1');
    const follow = vi.fn((/** @type {Event} */ event) => event.preventDefault());
    link.addEventListener('click', follow);
    row.querySelector('td')?.click();
    expect(follow).toHaveBeenCalledTimes(1);
    link.click();
    expect(follow).toHaveBeenCalledTimes(2);
  });

  it('shows the empty state only without rows', () => {
    const { lines } = setup();
    expect(lines.element.textContent).not.toContain('No lines yet');
    lines.update({ rows: [] });
    expect(lines.element.textContent).toContain('No lines yet');
  });
});

describe('meter', () => {
  it.each([
    [0n, 0],
    [1n, 1],
    [500n, 20],
    [999n, 39],
    [1000n, 40],
    [5000n, 40],
  ])('lights the right dots for %s of 1000', (value, dots) => {
    expect(litDots(value, 1000n)).toBe(dots);
  });

  it('says that a value is not known instead of showing zero', () => {
    const { element, update } = meter({ label: 'Score', value: null, max: 1000n });
    const bar = element.querySelector('[role=meter]');
    expect(bar?.getAttribute('aria-valuetext')).toBe('Not known yet');
    update({ value: 312n });
    expect(bar?.getAttribute('aria-valuetext')).toBe('312 of 1000');
    expect(element.querySelectorAll('.is-lit, .is-tip')).toHaveLength(12);
  });
});

describe('charts', () => {
  const format = String;

  it('draws nothing without real data', () => {
    const one = [{ label: 'Mon', value: 1n }];
    for (const chart of [
      sparkline({ title: 'Price', points: [], format }),
      sparkline({ title: 'Price', points: one, format }),
      barChart({ title: 'Paid', points: [], format }),
    ]) {
      expect(chart.element.querySelector('svg, .chart-columns')).toBeNull();
      expect(chart.element.textContent).toContain('no history');
    }
  });

  it('has every value as text and starts bars at zero', () => {
    const points = [50n, 100n].map((value, i) => ({ label: `Day ${i}`, value }));
    const { element } = barChart({ title: 'Paid', points, format });
    expect([...element.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual([
      '50',
      '100',
    ]);
    const bars = /** @type {HTMLElement[]} */ ([
      ...element.querySelectorAll('.chart-columns span'),
    ]);
    expect(bars.map((bar) => bar.style.height)).toEqual(['50%', '100%']);
  });

  it('places values between two others, also when they are all the same', () => {
    expect(share(15n, 10n, 20n)).toBe(0.5);
    expect(share(7n, 7n, 7n)).toBe(0.5);
    expect(share(0.25, 0, 1)).toBe(0.25);
  });
});
