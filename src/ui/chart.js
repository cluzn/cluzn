import './chart.css';
import { h, svg } from '../lib/dom.js';
import { nextId } from './id.js';
import { nextIndex } from './roving.js';

/** @typedef {{ label: string, value: bigint | number }} Point */
/**
 * @typedef {object} ChartProps
 * @property {string} title
 * @property {Point[]} points real values only, oldest first
 * @property {(value: any) => string} format
 * @property {string} [emptyText]
 */

/**
 * Where a value lies between two others, 0 to 1. BigInt is divided as BigInt and only the picture
 * gets a rounded number.
 *
 * @param {bigint | number} value @param {bigint | number} low @param {bigint | number} high
 */
export function share(value, low, high) {
  if (typeof value === 'bigint' && typeof low === 'bigint' && typeof high === 'bigint') {
    return high === low ? 0.5 : Number(((value - low) * 100_000n) / (high - low)) / 100_000;
  }
  return high === low ? 0.5 : (Number(value) - Number(low)) / (Number(high) - Number(low));
}

/**
 * The parts both charts have in common: title, the value being pointed at, keyboard and a table for
 * screen readers.
 *
 * @param {ChartProps} initial
 * @param {{ name: string, minimum: number, draw: (points: Point[]) => { shape: Node, left: (i: number) => number, top: (i: number) => number } }} type
 */
function chart(initial, { name, minimum, draw }) {
  let props = { ...initial };
  const id = nextId('chart');
  const element = h('figure', { class: `chart chart-${name}`, 'aria-labelledby': id });

  /** @param {Partial<ChartProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    const { title, points, format, emptyText = 'There is no history to draw yet.' } = props;
    const caption = h('figcaption', { class: 'chart-title', id }, title);
    if (points.length < minimum) {
      element.replaceChildren(caption, h('p', { class: 'chart-empty' }, emptyText));
      return;
    }

    const { shape, left, top } = draw(points);
    const readout = h('p', { class: 'chart-readout numeric' });
    const cursor = h('span', { class: 'chart-cursor' });
    const dot = h('span', { class: 'chart-dot' });
    const plot = h(
      'div',
      {
        class: 'chart-plot',
        tabindex: 0,
        role: 'group',
        'aria-label': `${title}. Use the arrow keys.`,
      },
      shape,
      cursor,
      dot,
    );
    let chosen = points.length - 1;

    /** @param {number} index @param {boolean} pointing */
    const point = (index, pointing) => {
      chosen = index;
      readout.replaceChildren(
        h('strong', null, format(points[index].value)),
        h('span', null, points[index].label),
      );
      plot.classList.toggle('is-pointing', pointing);
      plot.style.setProperty('--x', `${left(index) * 100}%`);
      plot.style.setProperty('--y', `${top(index) * 100}%`);
      for (const [i, mark] of [...shape.childNodes].entries()) {
        if (name === 'bars')
          /** @type {Element} */ (mark).classList.toggle('is-on', pointing && i === index);
      }
    };
    const rest = () => point(points.length - 1, false);

    plot.addEventListener('pointermove', (event) => {
      const box = plot.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      let nearest = 0;
      for (const i of points.keys()) {
        if (Math.abs(left(i) - x) < Math.abs(left(nearest) - x)) nearest = i;
      }
      point(nearest, true);
    });
    plot.addEventListener('pointerleave', rest);
    plot.addEventListener('blur', () => {
      readout.removeAttribute('aria-live');
      rest();
    });
    plot.addEventListener('keydown', (event) => {
      const next = nextIndex(event.key, chosen, points.length);
      if (next === null) return;
      event.preventDefault();
      // Only spoken for keys. A moving mouse would never let it finish a number.
      readout.setAttribute('aria-live', 'polite');
      point(next, true);
    });
    rest();

    const rows = points.map(({ label, value }) =>
      h('tr', null, h('th', { scope: 'row' }, label), h('td', null, format(value))),
    );
    element.replaceChildren(
      h('div', { class: 'chart-head' }, caption, readout),
      plot,
      h(
        'div',
        { class: 'chart-range numeric', 'aria-hidden': 'true' },
        h('span', null, points[0].label),
        points.length > 1 && h('span', null, points.at(-1)?.label),
      ),
      h('div', { class: 'visually-hidden' }, h('table', null, h('caption', null, title), rows)),
    );
  };
  update();
  return { element, update };
}

/** @param {Point[]} points @param {(a: bigint | number, b: bigint | number) => boolean} better */
const extreme = (points, better) =>
  points.reduce((best, { value }) => (better(value, best) ? value : best), points[0].value);

/** One value over time. Its scale runs from the lowest to the highest point. @param {ChartProps} props */
export const sparkline = (props) =>
  chart(props, {
    name: 'line',
    minimum: 2,
    draw(points) {
      const low = extreme(points, (a, b) => a < b);
      const high = extreme(points, (a, b) => a > b);
      const left = (/** @type {number} */ i) => i / (points.length - 1);
      const top = (/** @type {number} */ i) => 0.94 - 0.88 * share(points[i].value, low, high);
      const d = points.map((_, i) => `${i ? 'L' : 'M'}${left(i) * 100} ${top(i) * 100}`).join('');
      const line = svg('path', { d, 'vector-effect': 'non-scaling-stroke' });
      const box = { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' };
      return { shape: svg('svg', box, line), left, top };
    },
  });

/** Amounts side by side. Bars always start at zero. @param {ChartProps} props */
export const barChart = (props) =>
  chart(props, {
    name: 'bars',
    minimum: 1,
    draw(points) {
      const high = extreme(points, (a, b) => a > b);
      const zero = typeof high === 'bigint' ? 0n : 0;
      const height = (/** @type {number} */ i) =>
        high > zero ? Math.max(0, share(points[i].value, zero, high)) : 0;
      const left = (/** @type {number} */ i) => (i + 0.5) / points.length;
      const bars = points.map((_, i) => h('span', { style: { height: `${height(i) * 100}%` } }));
      return {
        shape: h('div', { class: 'chart-columns', 'aria-hidden': 'true' }, bars),
        left,
        top: (i) => 1 - height(i),
      };
    },
  });
