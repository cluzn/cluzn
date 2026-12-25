// The repayment wall. One stone can be reached with Tab, the others from there with the arrow keys.
import './wall.css';
import { transactionLink } from '../../config/chain.js';
import { brokenStone, cutStone, layWall } from '../../domain/wall.js';
import { h, svg } from '../../lib/dom.js';
import { formatUsdg } from '../../lib/money.js';
import { formatDate, formatDay } from '../../lib/time.js';

/** @typedef {import('./record.js').Loan} Loan */
/** @typedef {import('../../domain/wall.js').Box} Box */

const GAP = 6;
const STONE = 46;
const STONE_SMALL = 38;
const SMALL = 560;
/** A new wall is laid within this time, however many stones it has. */
const LAYING = 700;

const WORDS = {
  on_time: 'Repaid on time',
  late: 'Repaid late',
  defaulted: 'Never repaid',
};

/** @param {import('../../domain/wall.js').Shape} shape */
const points = (shape) => shape.map((pair) => pair.map((n) => n.toFixed(1)).join()).join(' ');

/** The shapes of one stone. @param {Box} box @param {Loan['outcome']} outcome @param {number} seed */
function drawStone(box, outcome, seed) {
  if (outcome === 'defaulted') {
    const { outline, splinters } = brokenStone(box, seed);
    return [
      svg('polygon', { class: 'stone-gap', points: points(outline) }),
      ...splinters.map((shape) =>
        svg('polygon', { class: 'stone-splinter', points: points(shape) }),
      ),
    ];
  }
  const { outline, ...faces } = cutStone(box, seed);
  return [
    svg('polygon', { class: 'stone-side', points: points(outline) }),
    svg('polygon', { class: 'stone-bottom', points: points(faces.bottom) }),
    svg('polygon', { class: 'stone-top', points: points(faces.top) }),
  ];
}

/** What each kind of stone means. */
const legend = () =>
  h(
    'ul',
    { class: 'wall-legend', role: 'list' },
    /** @type {Loan['outcome'][]} */ (['on_time', 'late', 'defaulted']).map((outcome, seed) =>
      h(
        'li',
        null,
        svg(
          'svg',
          { viewBox: '0 0 44 20', width: 44, height: 20, 'aria-hidden': 'true' },
          svg(
            'g',
            { class: 'stone', 'data-outcome': outcome },
            drawStone({ x: 0, y: 0, width: 44, height: 20 }, outcome, seed + 4),
          ),
        ),
        WORDS[outcome],
      ),
    ),
  );

/** @param {Loan} loan */
function details({ amount, outcome, counted, lineId, time, txHash }) {
  const note = {
    on_time: counted === false ? 'Too small or too short to count for the score.' : null,
    late: counted === false ? 'Counts only as a late loan.' : null,
    defaulted: 'This is what was still owed.',
  }[outcome];
  return [
    h('p', { class: 'wall-amount numeric' }, formatUsdg(amount)),
    h(
      'p',
      null,
      h('span', { class: 'wall-word', 'data-outcome': outcome }, WORDS[outcome]),
      `, ${formatDate(time)}, line ${lineId}. `,
      note && h('span', { class: 'dim' }, note),
    ),
    h(
      'a',
      { href: transactionLink(txHash), target: '_blank', rel: 'noreferrer' },
      'View transaction',
    ),
  ];
}

/** @param {Loan[]} newestFirst */
export function repaymentWall(newestFirst) {
  const loans = [...newestFirst].reverse();
  const drawing = svg('svg', {
    class: 'wall-drawing',
    role: 'group',
    'aria-label': 'Repayment wall',
  });
  const panel = h('div', { class: 'wall-details' });
  const place = h('div', { class: 'wall-place' }, drawing);
  const element = h('div', { class: 'wall' }, place, legend(), panel);

  /** @type {(Box & { link: SVGElement })[]} */
  let laid = [];
  let chosen = loans.length - 1;
  let isTouch = false;
  let isNew = true;

  /** @param {number} index */
  function choose(index) {
    laid[chosen]?.link.setAttribute('tabindex', '-1');
    laid[chosen]?.link.classList.remove('is-chosen');
    chosen = index;
    laid[chosen]?.link.setAttribute('tabindex', '0');
    laid[chosen]?.link.classList.add('is-chosen');
    panel.replaceChildren(...details(loans[index]));
  }

  /** The stone above or below, the one whose middle is nearest. @param {number} step -1 is up */
  function across(step) {
    const from = laid[chosen];
    const rows = [...new Set(laid.map(({ y }) => y))].sort((a, b) => a - b);
    const row = rows[rows.indexOf(from.y) + step];
    if (row === undefined) return chosen;
    const middle = (/** @type {Box} */ { x, width }) => x + width / 2;
    const near = (/** @type {Box} */ box) => Math.abs(middle(box) - middle(from));
    return laid.reduce(
      (best, box, i) => (box.y === row && (best === -1 || near(box) < near(laid[best])) ? i : best),
      -1,
    );
  }

  /** @param {KeyboardEvent} event */
  function move(event) {
    const next = {
      ArrowLeft: () => Math.max(0, chosen - 1),
      ArrowRight: () => Math.min(loans.length - 1, chosen + 1),
      ArrowUp: () => across(-1),
      ArrowDown: () => across(1),
      Home: () => 0,
      End: () => loans.length - 1,
    }[event.key]?.();
    if (next === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    laid[next].link.focus();
  }

  /** @param {number} width */
  function draw(width) {
    const hadFocus = drawing.contains(document.activeElement);
    const stone = width < SMALL ? STONE_SMALL : STONE;
    const { stones, height } = layWall(loans, { width, stone, gap: GAP });
    drawing.setAttribute('viewBox', `0 0 ${width} ${height + 2}`);
    drawing.setAttribute('height', String(height + 2));
    drawing.classList.toggle('is-new', isNew);
    laid = stones.map(({ loan, ...box }, i) => {
      const link = svg(
        'a',
        {
          class: 'stone',
          'data-outcome': loan.outcome,
          href: transactionLink(loan.txHash),
          target: '_blank',
          rel: 'noreferrer',
          tabindex: -1,
          'aria-label': `${WORDS[loan.outcome]}, ${formatUsdg(loan.amount)}, ${formatDay(loan.time)}. Opens the transaction.`,
          style: isNew ? { '--wait': `${Math.round((i / loans.length) * LAYING)}ms` } : {},
          onFocus: () => choose(i),
          onPointerenter: (/** @type {PointerEvent} */ event) => {
            if (event.pointerType === 'mouse') choose(i);
          },
          onPointerdown: (/** @type {PointerEvent} */ event) => {
            isTouch = event.pointerType !== 'mouse';
            // Fingers cannot hover. The first tap shows the loan, the link next to it opens it.
            if (isTouch) choose(i);
          },
          onClick: (/** @type {MouseEvent} */ event) => {
            // A click from the keyboard has no count.
            if (isTouch && event.detail > 0) event.preventDefault();
          },
        },
        drawStone(box, loan.outcome, i),
        svg('rect', {
          class: 'stone-ring',
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        }),
      );
      return { ...box, link };
    });
    drawing.replaceChildren(...laid.map(({ link }) => link));
    choose(chosen);
    if (hadFocus) laid[chosen].link.focus();
    isNew = false;
  }

  drawing.addEventListener('keydown', /** @type {EventListener} */ (move));
  let last = 0;
  new ResizeObserver(([{ contentRect }]) => {
    const width = Math.floor(contentRect.width);
    // The height changes with every drawing, which is no reason to draw again.
    if (width === last || width === 0) return;
    last = width;
    draw(width);
  }).observe(place);
  return element;
}
