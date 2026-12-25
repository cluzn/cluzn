// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { createWindowFocus } from '../../src/wallet/window-focus.js';

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

describe('the focus of the wallet window', () => {
  /** @type {HTMLButtonElement} */
  let button;
  /** @type {HTMLElement} */
  let page;
  beforeEach(() => {
    page = document.createElement('main');
    button = document.createElement('button');
    page.append(button);
    const modal = document.createElement('w3m-modal');
    modal.attachShadow({ mode: 'open' });
    document.body.replaceChildren(page, modal);
    button.focus();
  });
  /** The window draws itself a little after it says that it is open. */
  const draw = () => {
    const card = document.createElement('wui-card');
    card.tabIndex = 0;
    document.querySelector('w3m-modal')?.shadowRoot?.append(card);
    return card;
  };

  it('goes in when the window is drawn, and back when it closes', async () => {
    const move = createWindowFocus();
    move(true);
    expect(page.hasAttribute('inert')).toBe(true);
    const card = draw();
    await frame();
    await frame();
    expect(document.querySelector('w3m-modal')?.shadowRoot?.activeElement).toBe(card);
    move(false);
    expect(page.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('leaves alone what was out of reach before, and does nothing twice', () => {
    page.setAttribute('inert', '');
    const move = createWindowFocus();
    move(false);
    move(true);
    move(true);
    move(false);
    expect(page.hasAttribute('inert')).toBe(true);
  });
});
