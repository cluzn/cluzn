// A horizon of square dots that rises and falls like speech. Feed it a real level while the AI is
// answering, or let it speak on its own.
import { runWhileVisible } from './gl.js';

const STOPS = [
  [0, [120, 74, 10]],
  [0.35, [214, 150, 32]],
  [0.65, [246, 208, 104]],
  [1, [255, 246, 214]],
];

function colourAt(t) {
  for (let i = 1; i < STOPS.length; i += 1) {
    const [end, b] = STOPS[i];
    const [start, a] = STOPS[i - 1];
    if (t <= end) {
      const k = (t - start) / (end - start);
      return a.map((v, c) => Math.round(v + (b[c] - v) * k));
    }
  }
  return STOPS.at(-1)[1];
}

const rand = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** Level 0..1 of an imaginary speaker. A pure function of time, so every column can look back in time. */
export function speech(time) {
  if (time < 0) return 0;
  let start = 0;
  for (let i = 0; i < 400; i += 1) {
    const length = 1.6 + rand(i + 1) * 1.2;
    const pause = 0.2 + rand(i + 50) * 0.3;
    if (time % 600 < start + length + pause) {
      const t = (time % 600) - start;
      if (t > length) return 0;
      const syllable = Math.floor(t * 6);
      const inside = t * 6 - syllable;
      const strength = 0.45 + 0.55 * rand(i * 31 + syllable);
      const edge = Math.min(t / 0.12, (length - t) / 0.2, 1);
      return Math.sin(Math.PI * inside) ** 0.7 * strength * Math.max(edge, 0);
    }
    start += length + pause;
  }
  return 0;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ gap?: number, dot?: number, focus?: number }} options focus: 0..1, where the voice starts
 * @returns {{ destroy(): void, setLevel(level: number | null): void, level(): number }}
 */
export function createVoice(canvas, { gap = 12, dot = 5, focus = 0.5 } = {}) {
  const ctx = canvas.getContext('2d');
  const history = new Float32Array(256);
  let head = 0;
  let forced = null;
  let current = 0;
  let columns = [];
  let size = [0, 0];

  const layout = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (size[0] === width && size[1] === height && canvas.width === Math.round(width * ratio)) return;
    size = [width, height];
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.ceil(width / gap);
    const rows = Math.floor(height / gap);
    columns = Array.from({ length: count }, (_, i) => {
      const x = i / (count - 1);
      const away = Math.abs(x - focus);
      const hill = Math.exp(-(away ** 2) * 9);
      const shape = 0.22 + 0.5 * hill * (0.55 + 0.45 * Math.sin(i * 0.55) * Math.sin(i * 0.21 + 1)) + 0.14 * rand(i + 9);
      return { x: i * gap + gap / 2, away, rest: Math.max(2, Math.round(rows * Math.min(shape, 0.74))), band: rand(i + 200) * 6.28, rows };
    });
  };

  const paint = (time, moving) => {
    layout();
    const [width, height] = size;
    ctx.clearRect(0, 0, width, height);
    for (const column of columns) {
      const lag = Math.min(Math.round(column.away * 46), 255);
      const heard = moving ? history[(head - lag + 256) % 256] : 0;
      const wobble = 0.65 + 0.35 * Math.sin(time * 2.1 + column.band);
      const lift = heard * wobble * column.rows * 0.24;
      const settle = moving ? Math.sin(time * 0.8 + column.band) * 0.6 : 0;
      const tall = Math.min(column.rows, Math.max(1, Math.round(column.rest + lift + settle)));
      for (let r = 0; r < tall; r += 1) {
        const up = r / column.rows;
        const [red, green, blue] = colourAt(1 - Math.min(up * 1.25, 1));
        const top = r === tall - 1 ? 0.65 : 1;
        ctx.fillStyle = `rgba(${red},${green},${blue},${(0.95 - up * 0.55) * top})`;
        ctx.fillRect(column.x - dot / 2, height - (r + 0.5) * gap - dot / 2, dot, dot);
      }
    }
  };

  const stop = runWhileVisible(canvas, (time, delta) => {
    const target = forced ?? speech(time - 1.1);
    current += (target - current) * Math.min(delta * 22, 1);
    head = (head + 1) % 256;
    history[head] = current;
    paint(time, true);
  }, { still: () => paint(0, false) });

  return {
    /** A number from 0 to 1 while real output is streaming, or null to go back to its own voice. */
    setLevel(level) { forced = level === null ? null : Math.min(Math.max(level, 0), 1); },
    level: () => current,
    destroy: stop,
  };
}
