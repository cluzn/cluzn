// Tags for link previews and search engines. They need the full address of the site, which only the
// build knows, so they cannot stand in the page itself.
const NAME = 'Cluzn';

/** @param {string} text */
const escape = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/**
 * @param {{ title: string, description: string, siteUrl?: string, links?: string[] }} page
 *   siteUrl: without it everything that needs a full address is left out instead of guessed
 */
export function homeMeta({ title, description, siteUrl, links = [] }) {
  /** @type {[string, string, string][]} */
  const tags = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', NAME],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['name', 'twitter:card', 'summary_large_image'],
  ];
  const origin = siteUrl ? new URL(siteUrl).origin : null;
  if (origin) {
    tags.push(
      ['property', 'og:url', `${origin}/`],
      ['property', 'og:image', `${origin}/og.png`],
      ['property', 'og:image:width', '1200'],
      ['property', 'og:image:height', '630'],
      ['property', 'og:image:alt', 'The Cluzn logo: folded gold around an emerald'],
    );
  }
  const lines = tags.map(
    ([kind, name, text]) => `<meta ${kind}="${name}" content="${escape(text)}" />`,
  );
  if (origin) {
    const graph = [
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        name: NAME,
        url: `${origin}/`,
        description,
        publisher: { '@id': `${origin}/#organization` },
      },
      {
        '@type': 'Organization',
        '@id': `${origin}/#organization`,
        name: NAME,
        url: `${origin}/`,
        logo: `${origin}/icon-512.png`,
        ...(links.length > 0 && { sameAs: links }),
      },
    ];
    // "<" is written as an escape, so that no text in here can ever close the script.
    const data = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
    lines.push(
      `<link rel="canonical" href="${origin}/" />`,
      `<script type="application/ld+json">${data.replaceAll('<', '\\u003c')}</script>`,
    );
  }
  return lines.join('\n    ');
}
