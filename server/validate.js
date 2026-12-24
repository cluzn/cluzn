import { HttpError } from './errors.js';

/** More would not help anyone, and an attacker could make the answer as long as the question. */
const MOST_ISSUES = 3;

/**
 * @template {import('zod').ZodType} S
 * @param {S} schema
 * @param {unknown} value
 * @param {'path' | 'query' | 'body'} place
 * @returns {import('zod').output<S>}
 */
export function check(schema, value, place) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const problems = result.error.issues.slice(0, MOST_ISSUES).map(({ path, message }) => {
    const text = message.slice(0, 160);
    return path.length > 0 ? `${path.join('.')}: ${text}` : text;
  });
  throw new HttpError(400, 'invalid_input', `Check the ${place}. ${problems.join('. ')}.`);
}

/** Each name may come once, so that nobody has to guess which one counts. @param {URLSearchParams} search */
export function readQuery(search) {
  /** @type {Record<string, string>} */
  const query = Object.create(null);
  for (const [name, value] of search) {
    if (name in query) {
      throw new HttpError(400, 'invalid_input', 'Check the query. A name is there twice.');
    }
    query[name] = value;
  }
  // zod wants a plain object. A name such as __proto__ stays an ordinary, unknown field.
  return Object.fromEntries(Object.entries(query));
}
