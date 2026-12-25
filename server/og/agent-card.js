// The share image of an agent: its name, its score and its wall.
import { MAX_SCORE } from '../../src/domain/score.js';
import { brokenStone, cutStone, layWall } from '../../src/domain/wall.js';
import { formatUsdg } from '../../src/lib/money.js';
import { canWrite, createPicture, measure } from './picture.js';

/** @typedef {import('./picture.js').Colour} Colour */

const WIDTH = 1200;
const HEIGHT = 630;
const SIDE = 72;
const NAME_WIDTH = WIDTH - 2 * SIDE;
const GROUND = 566;
const WALL = { x: 560, width: WIDTH - SIDE - 560, stone: 34, gap: 5, rows: 6 };
const DOTS = 40;

/** From src/styles/tokens.css. @type {Record<string, Colour>} */
const INK = {
  page: [13, 47, 32],
  line: [47, 122, 89],
  paper: [244, 241, 230],
  dim: [211, 223, 214],
  gold300: [246, 208, 104],
  gold500: [240, 190, 60],
  gold700: [201, 138, 20],
  bad: [255, 157, 142],
};
/** The faces of a stone, from the lightest to the darkest. @type {Record<'on_time' | 'late', { top: Colour, left: Colour, right: Colour, bottom: Colour }>} */
const FACES = {
  on_time: { top: INK.gold300, left: INK.gold500, right: INK.gold500, bottom: INK.gold700 },
  late: {
    top: [124, 133, 84],
    left: [103, 113, 70],
    right: [103, 113, 70],
    bottom: [79, 89, 52],
  },
};

/** At most two lines, broken between words where that is possible. @param {string} text */
function toLines(text) {
  const fits = (/** @type {string} */ part) => measure('name', part, -1.5) <= NAME_WIDTH;
  /** @type {string[]} */
  const lines = [''];
  for (const word of text.split(' ')) {
    const line = lines[lines.length - 1];
    const longer = line === '' ? word : `${line} ${word}`;
    if (fits(longer)) lines[lines.length - 1] = longer;
    else {
      if (line !== '') lines.push('');
      for (const letter of word) {
        if (!fits(lines[lines.length - 1] + letter)) lines.push('');
        lines[lines.length - 1] += letter;
      }
    }
  }
  if (lines.length <= 2) return lines;
  let second = lines[1];
  while (!fits(`${second}…`)) second = second.slice(0, -1);
  return [lines[0], `${second.trimEnd()}…`];
}

/**
 * The name comes from a stranger. It only ever becomes pixels, letter by letter.
 *
 * @param {object} agent
 * @param {string} agent.id
 * @param {string} agent.name
 * @param {number} agent.score
 * @param {number} agent.repaid
 * @param {bigint} agent.volume
 * @param {import('../../src/domain/wall.js').Laid[]} agent.loans oldest first
 */
export function drawAgentCard({ id, name, score, repaid, volume, loans }) {
  const picture = createPicture(WIDTH, HEIGHT, INK.page);
  picture.logo(SIDE, 48);
  picture.write('brand', 'Cluzn', { x: SIDE + 88, y: 97, colour: INK.paper, tracking: -0.5 });
  const number = `Agent ${id}`;
  picture.write('text', number, {
    x: WIDTH - SIDE - measure('text', number),
    y: 94,
    colour: INK.dim,
  });

  // A name in letters that we do not have would be a row of gaps.
  const title = name.trim().replace(/\s+/g, ' ');
  const lines = toLines(title !== '' && canWrite('name', title) ? title : number);
  for (const [i, text] of lines.entries()) {
    picture.write('name', text, { x: SIDE, y: 228 + i * 76, colour: INK.paper, tracking: -1.5 });
  }

  const end = picture.write('score', String(score), {
    x: SIDE - 4,
    y: GROUND - 98,
    colour: INK.gold300,
    tracking: -5,
  });
  picture.write('text', `of ${MAX_SCORE.toLocaleString('en-US')}`, {
    x: end + 16,
    y: GROUND - 98,
    colour: INK.dim,
  });
  const lit = score === 0 ? 0 : Math.max(1, Math.floor((score * DOTS) / MAX_SCORE));
  for (let i = 0; i < DOTS; i += 1) {
    const [x, y] = [SIDE + i * 10, GROUND - 66];
    const colour = i < lit ? INK.gold500 : INK.line;
    picture.fill([[x, y], [x + 5, y], [x + 5, y + 5], [x, y + 5]], colour); // prettier-ignore
  }
  const said =
    repaid === 0
      ? 'No loans on the record yet'
      : `${repaid} ${repaid === 1 ? 'loan' : 'loans'} repaid, ${formatUsdg(volume)}`;
  picture.write('text', said, { x: SIDE, y: GROUND, colour: INK.paper });

  picture.fill(
    [
      [WALL.x, GROUND + 6],
      [WALL.x + WALL.width, GROUND + 6],
      [WALL.x + WALL.width, GROUND + 8],
      [WALL.x, GROUND + 8],
    ],
    INK.line,
  );
  const { stones, rows, height } = layWall(loans, WALL);
  // Only the newest rows have room.
  const below = Math.max(0, rows - WALL.rows) * (WALL.stone + WALL.gap);
  const top = GROUND + 3 - height + below;
  for (const [seed, { loan, ...box }] of stones.entries()) {
    const at = { ...box, x: box.x + WALL.x, y: box.y + top };
    if (at.y > GROUND) continue;
    if (loan.outcome === 'defaulted') {
      const { outline, splinters } = brokenStone(at, seed);
      picture.fill(outline, INK.bad, 0.22);
      for (const shape of splinters) picture.fill(shape, INK.bad);
    } else {
      const { outline, ...faces } = cutStone(at, seed);
      const colours = FACES[loan.outcome];
      picture.fill(outline, colours.left);
      for (const side of /** @type {const} */ (['left', 'right', 'bottom', 'top'])) {
        picture.fill(faces[side], colours[side]);
      }
    }
  }
  return picture.toPng();
}
