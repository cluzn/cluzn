// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { $, $$, h, mount, on, svg } from '../../src/lib/dom.js';

const ATTACK = '<img src=x onerror="globalThis.hacked = true"><script>hacked = true</script>';

afterEach(() => document.body.replaceChildren());

describe('h keeps text as text', () => {
  it('never parses a string child as HTML', () => {
    const element = h('p', null, ATTACK, [ATTACK]);
    document.body.append(element);
    expect(element.children).toHaveLength(0);
    expect([...element.childNodes].every((node) => node.nodeType === Node.TEXT_NODE)).toBe(true);
    expect(element.textContent).toBe(ATTACK + ATTACK);
    expect(document.querySelector('img, script')).toBeNull();
    expect(globalThis).not.toHaveProperty('hacked');
  });

  it('never lets an attribute value break out', () => {
    const element = h('a', { title: `">${ATTACK}`, 'data-name': ATTACK, class: ATTACK });
    expect(element.children).toHaveLength(0);
    expect(element.getAttribute('title')).toBe(`">${ATTACK}`);
    expect(element.dataset.name).toBe(ATTACK);
  });

  it('refuses props and tags that take markup or code', () => {
    expect(() => h('p', { innerHTML: ATTACK })).toThrow(TypeError);
    expect(() => h('iframe', { srcdoc: ATTACK })).toThrow(TypeError);
    expect(() => h('script', null, 'hacked = true')).toThrow(TypeError);
    expect(() => h('p', { onclick: 'hacked = true' })).toThrow(TypeError);
    expect(() => h('p', { style: 'color: red' })).toThrow(TypeError);
  });

  it.each([
    'javascript:alert(1)',
    ' JaVaScRiPt:alert(1)',
    'java\nscript:alert(1)',
    '\u0001javascript:alert(1)',
    'data:text/html,<script>1</script>',
    'vbscript:x',
  ])('drops the link %j', (href) => {
    expect(h('a', { href }, 'x').hasAttribute('href')).toBe(false);
  });

  it.each(['/agent?id=1', '#main', 'https://example.com/a?b=javascript:c', 'mailto:a@example.com'])(
    'keeps the link %j',
    (href) => expect(h('a', { href }).getAttribute('href')).toBe(href),
  );
});

describe('h builds elements', () => {
  it('sets classes, styles, data, aria and plain attributes', () => {
    const element = h('button', {
      class: ['a', false, null, 'b'],
      style: { '--fill': '40%', marginTop: '4px', color: null },
      'data-open': false,
      'aria-expanded': false,
      disabled: true,
      hidden: false,
      title: undefined,
    });
    expect(element.className).toBe('a b');
    expect(element.style.getPropertyValue('--fill')).toBe('40%');
    expect(element.style.marginTop).toBe('4px');
    expect(element.dataset.open).toBe('false');
    expect(element.getAttribute('aria-expanded')).toBe('false');
    expect(element.hasAttribute('disabled')).toBe(true);
    expect(element.hasAttribute('hidden')).toBe(false);
    expect(element.hasAttribute('title')).toBe(false);
  });

  it('takes nested children and skips empty ones, but keeps zero', () => {
    const element = h('p', null, 'a', null, undefined, false, true, 0, 5n, [
      h('b', null, 'c'),
      ['d'],
    ]);
    expect(element.textContent).toBe('a05cd');
    expect(element.querySelector('b')).not.toBeNull();
  });

  it('turns on* props into listeners and skips missing ones', () => {
    const click = vi.fn();
    const element = h('button', { onClick: click, oninput: undefined });
    element.click();
    expect(click).toHaveBeenCalledTimes(1);
    expect(element.hasAttribute('onclick')).toBe(false);
  });

  it('sets the live value of form controls', () => {
    const options = ['a', 'b'].map((value) => h('option', { value }, value));
    expect(h('select', { value: 'b' }, options)).toHaveProperty('value', 'b');
    expect(h('textarea', { value: ATTACK })).toHaveProperty('value', ATTACK);
    expect(h('input', { type: 'checkbox', checked: true })).toHaveProperty('checked', true);
  });
});

describe('svg', () => {
  it('draws in the SVG namespace and is as strict as h', () => {
    const drawing = svg('svg', { viewBox: '0 0 1 1' }, svg('title', null, ATTACK));
    expect(drawing.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(drawing.getAttribute('viewBox')).toBe('0 0 1 1');
    expect(drawing.querySelector('img, script')).toBeNull();
    expect(() => svg('script', null, 'hacked = true')).toThrow(TypeError);
    expect(() => svg('path', { onload: 'hacked = true' })).toThrow(TypeError);
  });
});

describe('helpers', () => {
  it('finds elements', () => {
    document.body.append(h('ul', null, h('li', null, '1'), h('li', null, '2')));
    expect($('li')?.textContent).toBe('1');
    expect($$('li').map((item) => item.textContent)).toEqual(['1', '2']);
    expect($('li', h('div'))).toBeNull();
  });

  it('mount replaces what was there and returns the node', () => {
    const box = h('div', null, 'old');
    const node = h('b', null, 'new');
    expect(mount(box, node)).toBe(node);
    expect(box.textContent).toBe('new');
  });

  it('on returns a function that stops listening', () => {
    const fn = vi.fn();
    const button = h('button');
    const stop = on(button, 'click', fn);
    button.click();
    stop();
    button.click();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
