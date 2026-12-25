// Writes tags for the head of a page, in the build and on the server. Pages in the browser build nodes.

/** @param {string} text */
export const escapeHtml = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

/** @param {[kind: string, name: string, text: string][]} tags */
export const writeTags = (tags) =>
  tags.map(([kind, name, text]) => `<meta ${kind}="${name}" content="${escapeHtml(text)}" />`);
