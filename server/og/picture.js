// A small painter: shapes, letters and a PNG at the end. Share images need nothing else, and so the
// server needs no graphics library.
import { crc32, deflateSync, inflateRawSync } from 'node:zlib';
import baked from './letters.js';

/** @typedef {[number, number, number]} Colour */
/** @typedef {{ box: [number, number, number, number], advance: number, start: number }} Glyph */
/** @typedef {{ size: number, glyphs: Map<string, Glyph>, pixels: Uint8Array }} Style */
/** @typedef {keyof typeof baked.styles} StyleName */

/** Lines inside of each row of pixels, for smooth edges. */
const FINE = 4;
const LINE_ENDS = /** @type {const} */ ([0, 1]);

const unpack = (/** @type {string} */ text) => inflateRawSync(Buffer.from(text, 'base64'));

/** Each pixel of a letter is half a byte. @type {Map<string, Style>} */
const styles = new Map(
  Object.entries(baked.styles).map(([name, { size, glyphs, pixels }]) => {
    let start = 0;
    const list = /** @type {[string, number, number, number, number, number][]} */ (glyphs).map(
      ([letter, x, y, w, h, advance]) => {
        const glyph = /** @type {Glyph} */ ({ box: [x, y, w, h], advance, start });
        start += w * h;
        return /** @type {const} */ ([letter, glyph]);
      },
    );
    return [name, { size, glyphs: new Map(list), pixels: unpack(pixels) }];
  }),
);
const styleOf = (/** @type {StyleName} */ name) => /** @type {Style} */ (styles.get(name));
const logo = { size: baked.logo.size, pixels: unpack(baked.logo.pixels) };

/** Whether our letters can write this. @param {StyleName} style @param {string} text */
export const canWrite = (style, text) => {
  const { glyphs } = styleOf(style);
  return [...text].every((letter) => glyphs.has(letter));
};

/** @param {StyleName} style @param {string} text @param {number} [tracking] */
export const measure = (style, text, tracking = 0) => {
  const { glyphs } = styleOf(style);
  return [...text].reduce((sum, letter) => sum + (glyphs.get(letter)?.advance ?? 0) + tracking, 0);
};

/** @param {string} type @param {Uint8Array} data */
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const frame = Buffer.alloc(body.length + 8);
  frame.writeUInt32BE(data.length, 0);
  body.copy(frame, 4);
  frame.writeUInt32BE(crc32(body), body.length + 4);
  return frame;
}

/** @param {number} width @param {number} height @param {Colour} ground */
export function createPicture(width, height, ground) {
  const pixels = new Uint8Array(width * height * 3);
  for (let i = 0; i < pixels.length; i += 3) pixels.set(ground, i);

  /** @param {number} x @param {number} y @param {Colour} colour @param {number} share 0 to 1 */
  const mix = (x, y, colour, share) => {
    if (x < 0 || y < 0 || x >= width || y >= height || share <= 0) return;
    const at = (y * width + x) * 3;
    const part = Math.min(share, 1);
    for (let i = 0; i < 3; i += 1) pixels[at + i] += (colour[i] - pixels[at + i]) * part;
  };

  return {
    /** Fills a shape. @param {[number, number][]} shape @param {Colour} colour @param {number} [strength] */
    fill(shape, colour, strength = 1) {
      const heights = shape.map(([, y]) => y);
      const last = Math.min(height, Math.ceil(Math.max(...heights)));
      for (let y = Math.max(0, Math.floor(Math.min(...heights))); y < last; y += 1) {
        /** @type {Map<number, number>} how much of each pixel is covered */
        const covered = new Map();
        for (let line = 0; line < FINE; line += 1) {
          const at = y + (line + 0.5) / FINE;
          const crossings = shape
            .flatMap(([x1, y1], i) => {
              const [x2, y2] = shape[(i + 1) % shape.length];
              return y1 <= at === y2 <= at ? [] : [x1 + ((at - y1) / (y2 - y1)) * (x2 - x1)];
            })
            .sort((a, b) => a - b);
          for (let i = 0; i + 1 < crossings.length; i += 2) {
            const [from, to] = LINE_ENDS.map((end) => crossings[i + end]);
            for (let x = Math.floor(from); x < to; x += 1) {
              const share = Math.min(to, x + 1) - Math.max(from, x);
              covered.set(x, (covered.get(x) ?? 0) + share / FINE);
            }
          }
        }
        for (const [x, share] of covered) mix(x, y, colour, share * strength);
      }
    },

    /** Writes from the left on a base line. Letters we do not have are left out.
     * @param {StyleName} name @param {string} text @param {{ x: number, y: number, colour: Colour, tracking?: number }} place */
    write(name, text, { x, y, colour, tracking = 0 }) {
      const { glyphs, pixels: ink } = styleOf(name);
      let at = x;
      for (const letter of text) {
        const glyph = glyphs.get(letter);
        if (!glyph) continue;
        const [left, top, w, h] = glyph.box;
        for (let i = 0; i < w * h; i += 1) {
          const half = glyph.start + i;
          const byte = ink[half >> 1];
          const value = half % 2 === 0 ? byte >> 4 : byte & 15;
          if (value === 0) continue;
          mix(Math.round(at) + left + (i % w), y + top + Math.floor(i / w), colour, value / 15);
        }
        at += glyph.advance + tracking;
      }
      return at;
    },

    /** The logo, as it is. @param {number} x @param {number} y */
    logo(x, y) {
      const { size, pixels: from } = logo;
      for (let i = 0; i < size * size; i += 1) {
        const [r, g, b, alpha] = from.subarray(i * 4, i * 4 + 4);
        mix(x + (i % size), y + Math.floor(i / size), [r, g, b], alpha / 255);
      }
    },

    /** @returns {Buffer<ArrayBuffer>} */
    toPng() {
      const rows = Buffer.alloc((width * 3 + 1) * height);
      for (let y = 0; y < height; y += 1) {
        rows.set(pixels.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
      }
      const head = Buffer.alloc(13);
      head.writeUInt32BE(width, 0);
      head.writeUInt32BE(height, 4);
      // 8 bits for each of red, green and blue.
      head.set([8, 2, 0, 0, 0], 8);
      return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', head),
        chunk('IDAT', deflateSync(rows, { level: 6 })),
        chunk('IEND', Buffer.alloc(0)),
      ]);
    },
  };
}
