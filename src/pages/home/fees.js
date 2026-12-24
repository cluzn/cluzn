import { runWhileVisible } from '../../engine/gl.js';
import { $, $$, h } from '../../lib/dom.js';
import { formatPercentBps, formatUsdg } from '../../lib/money.js';
import { HEIGHT, bend, feeLanes } from './fees-lanes.js';
import { readViews } from './views.js';

const PLANNED = [5_000, 2_000, 3_000];
/** Rows per second. */
const SPEED = 2.4;
/** The stream splits between these parts of its width. */
const SPLIT = [0.34, 0.78];

export async function setupFees() {
  const place = $('[data-fees]');
  const host = $('[data-fees-stream]');
  const label = $('[data-fees-label]');
  const total = $('[data-fees-total]');
  if (!place || !host || !label || !total) return;

  let lanes = feeLanes(PLANNED).lanes;
  /** @param {number[]} shares */
  const show = (shares) => {
    const split = feeLanes(shares);
    lanes = split.lanes;
    for (const [i, arm] of $$('[data-fees-arm]', place).entries()) {
      arm.style.setProperty('--at', `${split.centres[i] * 100}%`);
      const percent = $('[data-fees-percent]', arm);
      if (percent) percent.textContent = formatPercentBps(shares[i]);
    }
  };
  show(PLANNED);
  stream(host, () => lanes);

  try {
    const router = await readViews('CluznRouter', {
      stakingBps: 'uint16',
      burnBps: 'uint16',
      totalDistributed: 'uint256',
    });
    if (!router) return;
    const { stakingBps, burnBps, totalDistributed } = router;
    show([stakingBps, burnBps, 10_000 - stakingBps - burnBps]);
    label.textContent = 'Live split';
    total.textContent = `${formatUsdg(totalDistributed)} distributed so far.`;
  } catch (error) {
    console.warn('The split could not be read from the chain', error);
    total.textContent = 'The live split could not be read just now.';
  }
}

/** @param {HTMLElement} host @param {() => import('./fees-lanes.js').Lane[]} lanes */
function stream(host, lanes) {
  const canvas = /** @type {HTMLCanvasElement} */ (
    h('canvas', {
      role: 'img',
      'aria-label': 'A stream of fees that splits into stakers, buy and burn, and the treasury',
    })
  );
  const context = canvas.getContext('2d');
  if (!context) return;
  host.replaceChildren(canvas);
  const style = getComputedStyle(host);
  const colours = ['--gold-500', '--gold-700', '--em-500'].map((name) =>
    style.getPropertyValue(name),
  );

  /** @param {number} time */
  const paint = (time) => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const [width, height] = [canvas.clientWidth, canvas.clientHeight];
    if (
      canvas.width !== Math.round(width * ratio) ||
      canvas.height !== Math.round(height * ratio)
    ) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const pitch = height / HEIGHT;
    const dot = pitch * 0.42;
    const step = (time * SPEED) % 1;
    for (const { arm, from, to } of lanes()) {
      for (let i = -1; i * pitch < width; i += 1) {
        const x = (i + step + 0.5) * pitch;
        const along = bend((x / width - SPLIT[0]) / (SPLIT[1] - SPLIT[0]));
        context.fillStyle = along > 0.12 ? colours[arm] : colours[0];
        context.fillRect(x - dot / 2, (from + (to - from) * along) * pitch - dot / 2, dot, dot);
      }
    }
  };
  runWhileVisible(canvas, paint, { still: () => paint(0) });
}
