import { h } from '../lib/dom.js';
import { shorten } from '../ui/address.js';
import { toast } from '../ui/toast.js';
import { startWallet, wallet } from '../wallet/index.js';
import { addressMark } from './address-mark.js';
import { createWalletPanel, tellProblem } from './wallet-panel.js';

/**
 * @param {HTMLElement[]} buttons in the header and in the menu
 * @param {() => void} closeMenu the menu covers everything else, also the wallet window
 */
export function setupWalletButtons(buttons, closeMenu) {
  const panel = createWalletPanel();
  let switching = false;
  // The press that closes the panel must not open it again.
  let wasOpen = false;

  const draw = () => {
    const { status, address } = wallet.get();
    for (const button of buttons) {
      button.dataset.state = status;
      const busy = status === 'connecting' || switching;
      if (busy) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      if (address && status !== 'wrongNetwork') {
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-label', `Your wallet ${shorten(address)}`);
        button.replaceChildren(
          addressMark(address),
          h('span', { class: 'mono' }, shorten(address)),
        );
        continue;
      }
      button.removeAttribute('aria-haspopup');
      button.removeAttribute('aria-label');
      const label = busy
        ? switching
          ? 'Waiting for wallet'
          : 'Connecting'
        : status === 'wrongNetwork'
          ? 'Switch to Robinhood Chain'
          : 'Connect wallet';
      button.replaceChildren(h('span', { class: ['button-text', busy && 'is-busy'] }, label));
    }
  };

  const press = async () => {
    const { status } = wallet.get();
    if (status === 'connecting' || switching) return;
    closeMenu();
    if (status === 'connected' || status === 'signedIn') {
      if (!wasOpen) panel.showPopover();
    } else if (status === 'wrongNetwork') {
      switching = true;
      draw();
      try {
        await wallet.switchNetwork();
      } catch (error) {
        await tellProblem(error);
        // Whoever stays on the other network still needs a way to disconnect.
        if (wallet.get().address) panel.showPopover();
      } finally {
        switching = false;
        draw();
      }
    } else {
      await wallet.connect();
    }
  };

  for (const button of buttons) {
    button.addEventListener('pointerdown', () => {
      wasOpen = panel.matches(':popover-open');
    });
    button.addEventListener('click', async () => {
      await press();
      wasOpen = false;
    });
  }
  wallet.subscribe((state) => state, draw);
  wallet.subscribe(
    ({ error }) => error,
    (text) => {
      if (text) toast({ tone: 'bad', text });
    },
  );
  draw();
  startWallet();
}
