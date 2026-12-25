/**
 * Reads a whole number that somebody typed. Nothing typed yet is no mistake.
 *
 * @param {string} text
 * @param {{ most: number, unit: string }} limits
 * @returns {{ value: number | null, error: string | null }}
 */
export function readWhole(text, { most, unit }) {
  const typed = text.trim();
  if (typed === '') return { value: null, error: null };
  const value = /^\d{1,6}$/.test(typed) ? Number(typed) : 0;
  return value >= 1 && value <= most
    ? { value, error: null }
    : { value: null, error: `Enter whole ${unit} from 1 to ${most.toLocaleString('en-US')}.` };
}
