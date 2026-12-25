// Finds every number, date and address in an answer and looks for it in the function results. The model
// is good with words and bad with numbers, so no answer is final before this has read it.

/** @typedef {{ kind: 'number' | 'date' | 'time' | 'address' | 'word', start: number, end: number, text: string, values: string[], unit: string | null }} Token */
/** @typedef {{ step: number, input: any, result: any }} Evidence step: where the result is shown */
/** @typedef {{ start: number, end: number, step: number }} Link */

/** The assistant answers in the language of the question, so months come in many. */
const LANGUAGES = 'en hi bn mr ta te ur es pt fr de it nl pl ru uk tr id vi ar fa'.split(' ');
const MONTH_NAMES = new Map(
  LANGUAGES.flatMap((language) =>
    /** @type {const} */ (['long', 'short']).flatMap((month) =>
      Array.from({ length: 12 }, (_, i) => {
        // With a day, because some languages change the month then.
        const parts = new Intl.DateTimeFormat(`${language}-u-ca-gregory`, {
          day: 'numeric',
          month,
          timeZone: 'UTC',
        }).formatToParts(Date.UTC(2027, i, 9));
        const name = parts.find(({ type }) => type === 'month')?.value ?? '';
        return /** @type {const} */ ([name.toLowerCase().replace(/\.$/, ''), i + 1]);
      }),
    ),
  ),
);
/** Names that contain a number without saying one. */
const TERMS = /\b(?:ERC|EIP)-\d+\b/gi;

/** 10 to this power. */
const SCALES = /** @type {Record<string, number>} */ ({
  k: 3,
  thousand: 3,
  m: 6,
  million: 6,
  b: 9,
  billion: 9,
  lakh: 5,
  crore: 7,
});
const UNITS = /** @type {Record<string, string>} */ ({
  '%': '%',
  percent: '%',
  'per cent': '%',
  usdg: 'USDG',
  usd: 'USDG',
  dollar: 'USDG',
  dollars: 'USDG',
  $: 'USDG',
  clzn: 'CLZN',
});
const SMALL =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const NUMBER_WORD = `(?:${[...SMALL, ...TENS, 'hundred', 'thousand', 'million'].join('|')})`;

/** Digits of any script become 0 to 9. Every sign keeps its place. @param {string} text */
const plainDigits = (text) =>
  text.replace(/\p{Nd}/gu, (digit) => {
    const code = /** @type {number} */ (digit.codePointAt(0));
    if (code < 128) return digit;
    // The ten digits of a script stand in a row.
    let zero = code;
    while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && code - zero < 9) zero -= 1;
    return String(code - zero).padEnd(digit.length, ' ');
  });

/** @param {string} whole @param {string} fraction @param {number} scale */
function normal(whole, fraction, scale) {
  const padded = fraction.padEnd(scale, '0');
  const left = (whole + padded.slice(0, scale)).replace(/^0+(?=\d)/, '');
  const right = padded.slice(scale).replace(/0+$/, '');
  return `${left || '0'}${right && `.${right}`}`;
}

/** Everything that this could mean: "1,500" is 1500 here and 1.5 there. @param {string} text @param {number} [scale] */
function readings(text, scale = 0) {
  const parts = text.split(/[.,'’\u00a0\u202f]/);
  const marks = text.replace(/\d/g, '');
  /** @type {Set<string>} */
  const all = new Set();
  const grouped = parts.slice(1).every((part) => part.length === 3) && new Set(marks).size <= 1;
  if (parts.length === 1) all.add(normal(text, '', scale));
  else {
    if (grouped) all.add(normal(parts.join(''), '', scale));
    const last = marks.at(-1);
    // The point of a decimal comes once, and after all the others.
    if ((last === '.' || last === ',') && marks.indexOf(last) === marks.length - 1) {
      all.add(normal(parts.slice(0, -1).join(''), /** @type {string} */ (parts.at(-1)), scale));
    }
  }
  return [...all];
}

/** "twenty five" is 25. @param {string} text */
function wordsToNumber(text) {
  let total = 0;
  let now = 0;
  for (const word of text.toLowerCase().split(/[\s-]+/)) {
    if (SMALL.includes(word)) now += SMALL.indexOf(word);
    else if (TENS.includes(word)) now += (TENS.indexOf(word) + 2) * 10;
    else if (word === 'hundred') now = Math.max(now, 1) * 100;
    else {
      total += Math.max(now, 1) * (word === 'million' ? 1_000_000 : 1_000);
      now = 0;
    }
  }
  return String(total + now);
}

const two = (/** @type {string | number} */ value) => String(value).padStart(2, '0');

/** @typedef {{ kind: Token['kind'], pattern: RegExp, read: (match: RegExpExecArray) => { values: string[], unit?: string | null } | null }} Rule */
/** In this order. What one rule has taken the next ones do not see. @type {Rule[]} */
const RULES = [
  {
    kind: 'address',
    pattern: /0x[0-9a-f]+(?:(?:…|\.{2,3})[0-9a-f]*)?/gi,
    read: ([text]) => ({ values: [text.toLowerCase().replace(/\.{2,3}/, '…')] }),
  },
  {
    kind: 'date',
    pattern: /\b(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+Z?)?/g,
    read: ([, year, month, day]) => ({ values: [`${year}-${month}-${day}`] }),
  },
  {
    kind: 'date',
    pattern:
      /(?<![\p{L}\p{M}\d])(\d{1,2})(?:st|nd|rd|th|\.)?\s+(?:of\s+|de\s+)?([\p{L}\p{M}]+)\.?(?:,?\s+(?:de\s+)?(\d{4})(?!\d))?/giu,
    read: ([, day, month, year]) => named(day, month, year),
  },
  {
    kind: 'date',
    pattern: new RegExp(
      `\\b([a-z]{3,9})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`,
      'gi',
    ),
    read: ([, month, day, year]) => named(day, month, year),
  },
  {
    kind: 'date',
    pattern: /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/g,
    read: ([, a, b, year]) => ({
      values: [`${year}-${two(b)}-${two(a)}`, `${year}-${two(a)}-${two(b)}`],
    }),
  },
  {
    kind: 'time',
    pattern: /\b(\d{1,2}):(\d{2})(?::\d{2})?\b/g,
    read: ([, hour, minute]) => ({ values: [`${two(hour)}:${minute}`] }),
  },
  {
    kind: 'number',
    pattern:
      /([$€£₹]\s?)?(?<![\p{L}\p{M}\d_])(\d+(?:[.,'’\u00a0\u202f]\d+)*)(?:\s?(thousand|million|billion|lakh|crore|k|m|b)(?![\p{L}\p{M}\d]))?(?:\s?(%|percent|per cent|USDG|USD|dollars?|CLZN)(?![\p{L}\p{M}\d]))?/giu,
    read: ([, sign, digits, scale, unit]) => ({
      values: readings(digits, SCALES[scale?.toLowerCase()] ?? 0),
      unit: unit
        ? UNITS[unit.toLowerCase()]
        : sign
          ? // Only the dollar has a place here. Any other money is wrong in itself.
            (UNITS[sign.trim()] ?? 'other money')
          : null,
    }),
  },
  {
    kind: 'number',
    pattern: new RegExp(
      `\\b(${NUMBER_WORD}(?:[\\s-]+${NUMBER_WORD})*)\\s+(percent|per cent|USDG|USD|dollars?|CLZN)\\b`,
      'gi',
    ),
    read: ([, words, unit]) => ({
      values: [wordsToNumber(words)],
      unit: UNITS[unit.toLowerCase()],
    }),
  },
  // Letters and digits in one word, such as the name of a GPU.
  {
    kind: 'word',
    pattern: /[\p{L}\d_]*\p{L}[\p{L}\d_]*\d[\p{L}\d_]*|[\p{L}\d_]*\d[\p{L}\d_]*\p{L}[\p{L}\d_]*/gu,
    read: ([text]) => ({ values: [text.toLowerCase()] }),
  },
];

/** @param {string} day @param {string} month @param {string | undefined} year */
function named(day, month, year) {
  const index = MONTH_NAMES.get(month.toLowerCase());
  if (!index || Number(day) < 1 || Number(day) > 31) return null;
  return { values: [`${year ?? '*'}-${two(index)}-${two(day)}`] };
}

/** @param {string} text @returns {Token[]} in the order they stand in the text */
export function findTokens(text) {
  const blank = (/** @type {string} */ found) => ' '.repeat(found.length);
  let rest = plainDigits(text)
    .replace(TERMS, blank)
    // The numbers of a list are not part of what it says.
    .replace(/^[ \t]*\d{1,2}[.)](?=\s)(?!\s+\p{L}+\.?\s+\d{4})/gmu, blank);
  /** @type {Token[]} */
  const tokens = [];
  for (const { kind, pattern, read } of RULES) {
    rest = rest.replace(pattern, (...found) => {
      const groups = typeof found.at(-1) === 'object' ? found.slice(0, -3) : found.slice(0, -2);
      const start = /** @type {number} */ (found[groups.length]);
      const match = /** @type {any} */ (groups);
      const token = read(match);
      if (!token) return found[0];
      const end = start + found[0].length;
      const { values, unit = null } = token;
      tokens.push({ kind, start, end, text: text.slice(start, end).trim(), values, unit });
      return blank(found[0]);
    });
  }
  return tokens.sort((a, b) => a.start - b.start);
}

/** Text that a stranger wrote, or that was searched for. It is never evidence for anything. */
const STRANGE = new Set(['agentName', 'query', 'name', 'link']);
/** Long codes in which any number could be found by accident. */
const OPAQUE = new Set(['data']);

/**
 * All texts and numbers in a result, and apart from them the names that strangers chose.
 *
 * @param {unknown} value @param {string[]} texts @param {string[]} names
 */
function collect(value, texts, names) {
  if (typeof value === 'string' || typeof value === 'number') texts.push(String(value));
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (STRANGE.has(key)) names.push(String(item));
    else if (!OPAQUE.has(key)) collect(item, texts, names);
  }
}

/** Takes names in quotes out of a text and keeps the place of everything else. @param {string} text @param {string[]} names */
const withoutNames = (text, names) =>
  names.reduce(
    (rest, name) =>
      name === ''
        ? rest
        : ['""', '“”', "''", '«»', '„“'].reduce((now, [open, close]) => {
            const quoted = `${open}${name}${close}`;
            return now.replaceAll(quoted, ' '.repeat(quoted.length));
          }, rest),
    text,
  );

/** @param {Token} token @param {Token} fact */
function fits(token, fact) {
  if (token.kind !== fact.kind) return false;
  if (token.unit && token.unit !== fact.unit) return false;
  return token.values.some((value) =>
    fact.values.some((known) => {
      if (token.kind === 'date' && value.startsWith('*')) return known.endsWith(value.slice(1));
      if (token.kind !== 'address' || !value.includes('…')) return known === value;
      const [head, tail] = value.split('…');
      return head.length > 4 && known.startsWith(head) && known.endsWith(tail);
    }),
  );
}

/**
 * @param {string} answer
 * @param {Evidence[]} evidence
 * @param {string} [words] what the user wrote. It proves no number, but a name such as H100 may be repeated.
 * @returns {{ missing: string[], links: Link[] }} missing: what has no source, as it stands in the text
 */
export function check(answer, evidence, words = '') {
  const called = findTokens(words).filter(({ kind }) => kind === 'word');
  /** @type {string[]} */
  const names = [];
  const sources = evidence.map(({ step, input, result }) => {
    /** @type {string[]} */
    const texts = [];
    collect([input, result], texts, names);
    // One by one, so that two values next to each other never become a third.
    return { step, facts: texts.flatMap(findTokens) };
  });
  // The rule for dates takes the clock with it, so that is added here.
  for (const [i, { result }] of evidence.entries()) {
    const times = JSON.stringify(result).matchAll(/T(\d{2}:\d{2}):\d{2}/g);
    for (const [text, time] of times) {
      sources[i].facts.push({ kind: 'time', start: 0, end: 0, text, values: [time], unit: null });
    }
  }
  /** @type {string[]} */
  const missing = [];
  /** @type {Link[]} */
  const links = [];
  for (const token of findTokens(withoutNames(answer, names))) {
    const found = sources.find(({ facts }) => facts.some((fact) => fits(token, fact)));
    if (found) links.push({ start: token.start, end: token.end, step: found.step });
    else if (!called.some((name) => fits(token, name))) missing.push(token.text);
  }
  return { missing: [...new Set(missing)], links };
}
