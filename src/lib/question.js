// Carries a question from one page to /ask. Not in the address, because addresses end up in histories
// and server logs.
const KEY = 'cluzn:question';

/** @param {string} text */
export function passQuestion(text) {
  try {
    sessionStorage.setItem(KEY, text);
  } catch (error) {
    // Storage can be switched off. The visitor then has to write the question again on /ask.
    console.warn('The question could not be carried over', error);
  }
}

/** Gives the question once. A reload of /ask starts empty. */
export function takeQuestion() {
  try {
    const text = sessionStorage.getItem(KEY) ?? '';
    sessionStorage.removeItem(KEY);
    return text;
  } catch (error) {
    console.warn('The question could not be read', error);
    return '';
  }
}
