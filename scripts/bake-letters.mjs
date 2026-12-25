// Builds server/og/letters.js: the letters of our fonts and the logo as pixels, for the share images.
// Only needed when a font, a size or the logo changes: node scripts/bake-letters.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const FONTS = 'node_modules/@fontsource-variable';
const file = (path) => readFileSync(path).toString('base64');
const range = (from, to) =>
  Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i));
const LATIN = [
  ...range(0x20, 0x7e),
  ...range(0xa1, 0xac),
  ...range(0xae, 0x17f),
  '–',
  '—',
  '‘',
  '’',
  '“',
  '”',
  '…',
];
const STYLES = {
  name: { family: 'Newsreader', weight: 340, size: 76, letters: LATIN },
  score: { family: 'Newsreader', weight: 340, size: 150, letters: [...'0123456789'] },
  brand: { family: 'Inter Tight', weight: 600, size: 36, letters: [...'Cluzn'] },
  text: { family: 'Inter Tight', weight: 450, size: 28, letters: LATIN.slice(0, 95) },
};
const LOGO = 72;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
const fonts = [
  [
    'Newsreader',
    `${FONTS}/newsreader/files/newsreader-latin-opsz-normal.woff2`,
    'U+0000-00FF,U+2000-206F',
  ],
  ['Newsreader', `${FONTS}/newsreader/files/newsreader-latin-ext-opsz-normal.woff2`, 'U+0100-02FF'],
  ['Inter Tight', `${FONTS}/inter-tight/files/inter-tight-latin-wght-normal.woff2`, 'U+0000-00FF'],
].map(([family, path, unicodeRange]) => ({ family, unicodeRange, data: file(path) }));

const baked = await page.evaluate(
  async ({ fonts, styles, logo, logoSize }) => {
    for (const { family, unicodeRange, data } of fonts) {
      const face = new FontFace(family, `url(data:font/woff2;base64,${data})`, {
        weight: '200 800',
        unicodeRange,
      });
      document.fonts.add(await face.load());
    }
    const canvas = document.createElement('canvas');
    const context = /** @type {CanvasRenderingContext2D} */ (
      canvas.getContext('2d', { willReadFrequently: true })
    );
    const result = {};
    for (const [name, { family, weight, size, letters }] of Object.entries(styles)) {
      const pad = Math.ceil(size * 0.3);
      canvas.width = Math.ceil(size * 1.8);
      canvas.height = Math.ceil(size * 1.6);
      const base = Math.ceil(size * 1.2);
      context.font = `${weight} ${size}px "${family}"`;
      const glyphs = [];
      for (const letter of letters) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillText(letter, pad, base);
        const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
        let [left, top, right, bottom] = [width, height, -1, -1];
        for (let i = 0; i < width * height; i += 1) {
          if (data[i * 4 + 3] < 8) continue;
          const [x, y] = [i % width, Math.floor(i / width)];
          [left, top, right, bottom] = [
            Math.min(left, x),
            Math.min(top, y),
            Math.max(right, x),
            Math.max(bottom, y),
          ];
        }
        const pixels = [];
        for (let y = top; y <= bottom; y += 1)
          for (let x = left; x <= right; x += 1)
            pixels.push(Math.round(data[(y * width + x) * 4 + 3] / 17));
        const advance = Math.round(context.measureText(letter).width * 100) / 100;
        glyphs.push(
          right < 0
            ? { letter, box: [0, 0, 0, 0], advance, pixels: [] }
            : {
                letter,
                box: [left - pad, top - base, right - left + 1, bottom - top + 1],
                advance,
                pixels,
              },
        );
      }
      result[name] = { size, glyphs };
    }
    const image = new Image();
    image.src = `data:image/png;base64,${logo}`;
    await image.decode();
    canvas.width = logoSize;
    canvas.height = logoSize;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, logoSize, logoSize);
    return { styles: result, logo: [...context.getImageData(0, 0, logoSize, logoSize).data] };
  },
  { fonts, styles: STYLES, logo: file('public/logo.png'), logoSize: LOGO },
);
await browser.close();

const pack = (bytes) => deflateRawSync(Buffer.from(bytes), { level: 9 }).toString('base64');
const styles = Object.fromEntries(
  Object.entries(baked.styles).map(([name, { size, glyphs }]) => {
    const values = glyphs.flatMap(({ pixels }) => pixels);
    const halves = [];
    for (let i = 0; i < values.length; i += 2) halves.push((values[i] << 4) | (values[i + 1] ?? 0));
    return [
      name,
      {
        size,
        glyphs: glyphs.map(({ letter, box, advance }) => [letter, ...box, advance]),
        pixels: pack(halves),
      },
    ];
  }),
);
writeFileSync(
  'server/og/letters.js',
  `// Built by scripts/bake-letters.mjs. Do not edit.\nexport default ${JSON.stringify({ styles, logo: { size: LOGO, pixels: pack(baked.logo) } })};\n`,
);
console.log(
  'server/og/letters.js',
  Math.round(readFileSync('server/og/letters.js').length / 1024),
  'KB',
);
