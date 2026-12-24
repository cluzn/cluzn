import './wallet-panel.css';
import { addressLink, chain } from '../config/chain.js';
import { h } from '../lib/dom.js';
import { formatClzn, formatFixed, formatUsdg } from '../lib/money.js';
import { button } from '../ui/button.js';
import { copyButton } from '../ui/copy-button.js';
import { icons } from '../ui/icons.js';
import { keyValue } from '../ui/key-value.js';
import { toast } from '../ui/toast.js';
import { balances, wallet } from '../wallet/index.js';
import { addressMark } from './address-mark.js';

const UNKNOWN = '–';

/** @param {unknown} error */
export async function tellProblem(error) {
  const { explain } = await import('../wallet/errors.js');
  const { kind, text } = explain(error);
  if (kind === 'failed') console.warn(error);
  toast({ tone: kind === 'failed' ? 'bad' : 'info', text });
}

/** What opens under the button once a wallet is connected. */
export function createWalletPanel() {
  const mark = h('span', { class: 'wallet-mark' });
  const full = h('p', { class: 'wallet-address mono' });
  const facts = keyValue({ rows: [] });
  const explorer = h(
    'a',
    { class: 'button button-secondary button-36', target: '_blank', rel: 'noreferrer' },
    'View on explorer',
    icons.external(),
  );
  const signedIn = h('p', { class: 'wallet-signed' }, icons.check(), 'Signed in');

  /** Runs one action and shows on its button that it runs.
   * @param {ReturnType<typeof button>} control @param {string} busy @param {() => Promise<unknown>} work */
  const act = async (control, busy, work) => {
    control.update({ busy });
    try {
      await work();
    } catch (error) {
      await tellProblem(error);
    } finally {
      control.update({ busy: null });
    }
  };
  const signIn = button({
    label: 'Sign in',
    kind: 'primary',
    onClick: () => act(signIn, 'Waiting for wallet', wallet.signIn),
  });
  const change = button({
    label: 'Switch to Robinhood Chain',
    kind: 'primary',
    onClick: () => act(change, 'Waiting for wallet', wallet.switchNetwork),
  });
  const everywhere = button({
    label: 'Sign out everywhere',
    kind: 'quiet',
    size: 36,
    onClick: () => act(everywhere, 'Signing out', wallet.signOutEverywhere),
  });
  const leave = button({
    label: 'Disconnect',
    size: 36,
    onClick: () => act(leave, 'Disconnecting', wallet.disconnect),
  });

  const close = h(
    'button',
    // The focus has to come along, or a keyboard would stay behind in the page.
    { type: 'button', class: 'wallet-close', 'aria-label': 'Close', autofocus: true },
    icons.cross(),
  );
  const element = h(
    'div',
    { class: 'wallet-panel', popover: 'auto', role: 'dialog', 'aria-label': 'Your wallet' },
    h('div', { class: 'wallet-who' }, mark, full, close),
    h(
      'div',
      { class: 'wallet-row' },
      copyButton({ label: 'Copy address', text: () => wallet.get().address ?? '' }).element,
      explorer,
    ),
    facts.element,
    signIn.element,
    change.element,
    signedIn,
    h('div', { class: 'wallet-row wallet-ends' }, leave.element, everywhere.element),
  );

  close.addEventListener('click', () => element.hidePopover());

  const show = () => {
    const { address, status, signedIn: hasSession, connector } = wallet.get();
    if (!address) {
      if (element.matches(':popover-open')) element.hidePopover();
      return;
    }
    mark.replaceChildren(addressMark(address));
    full.textContent = address;
    explorer.setAttribute('href', addressLink(address));
    const wrong = status === 'wrongNetwork';
    const { eth, usdg, clzn } = balances.get();
    facts.update({
      rows: [
        { label: 'ETH', value: eth === null ? UNKNOWN : formatFixed(eth, 18, 4) },
        { label: 'USDG', value: usdg === null ? UNKNOWN : formatUsdg(usdg, { symbol: false }) },
        { label: 'CLZN', value: clzn === null ? UNKNOWN : formatClzn(clzn, { symbol: false }) },
        { label: 'Network', value: wrong ? 'Another network' : chain.name },
        { label: 'Wallet', value: connector },
      ],
    });
    signIn.element.hidden = wrong || hasSession;
    change.element.hidden = !wrong;
    signedIn.hidden = !hasSession;
    everywhere.element.hidden = !hasSession;
  };
  wallet.subscribe((state) => state, show);
  balances.subscribe((state) => state, show);
  show();
  document.body.append(element);
  return element;
}
