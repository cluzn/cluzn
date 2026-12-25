// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { readEvents } from '../../src/lib/events.js';
import { parseMarkdown } from '../../src/lib/markdown.js';
import { renderAnswer } from '../../src/pages/ask/answer.js';

describe('the small part of Markdown', () => {
  it('knows paragraphs, lists, bold, code and links to this site', () => {
    const text = 'One\ntwo\n\n- **a** b\n\n- `c`\n1. [Docs](/docs)\n### End';
    const blocks = parseMarkdown(text);
    expect(blocks.map(({ kind, lines }) => [kind, lines.length])).toEqual([
      ['text', 2],
      ['bullets', 2],
      ['numbers', 1],
      ['text', 1],
    ]);
    for (const { lines } of blocks) {
      for (const { text: words, start } of lines.flat()) {
        expect(text.slice(start, start + words.length)).toBe(words);
      }
    }
  });

  it('lets nothing foreign onto the page', () => {
    const place = document.createElement('div');
    place.append(
      ...renderAnswer(
        '<img src=x onerror=alert(1)> ![a](https://e.example/a.png) [b](https://e.example) [c](//e.example) [d](javascript:alert(1)) [e](/\\e.example)',
        [],
        () => {},
      ),
    );
    expect(place.querySelector('img, a, script')).toBeNull();
    expect(place.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('links numbers to their step, also inside of bold words', () => {
    const open = vi.fn();
    const text = 'It costs **0.50 USDG** for 25 USDG.';
    const place = document.createElement('div');
    place.append(
      ...renderAnswer(
        text,
        [
          { start: 11, end: 20, step: 1 },
          { start: 27, end: 34, step: 2 },
        ],
        open,
      ),
    );
    const links = [...place.querySelectorAll('button')];
    expect(links.map((link) => link.textContent)).toEqual(['0.50 USDG', '25 USDG']);
    expect(place.textContent).toBe('It costs 0.50 USDG for 25 USDG.');
    links[1].click();
    expect(open).toHaveBeenCalledWith(2);
  });
});

describe('events in a stream', () => {
  it('are put together again wherever the stream was cut', async () => {
    const text =
      ': still here\n\nevent: token\ndata: {"text":"a\\n\\nb"}\n\nevent: done\ndata: {}\n\n';
    const pieces = (async function* () {
      for (const sign of text) yield sign;
    })();
    const list = [];
    for await (const event of readEvents(pieces)) list.push(event);
    expect(list).toEqual([{ type: 'token', text: 'a\n\nb' }, { type: 'done' }]);
  });
});
