import './picker.css';
import { connect, injected } from '@wagmi/core';
import { chain } from '../config/chain.js';
import { h } from '../lib/dom.js';
import { dialog } from '../ui/dialog.js';
import { notice } from '../ui/notice.js';
import { explain } from './errors.js';

/** The picture comes from the wallet itself. Anything but a plain image is left out. @param {string | undefined} icon */
function picture(icon) {
  const image = new Image(32, 32);
  image.alt = '';
  if (icon && /^data:image\/(png|jpeg|webp|svg\+xml)[;,]/.test(icon.trim()))
    image.src = icon.trim();
  return image;
}

/**
 * Our own small list, for when the large one is not there. Settles when it is closed.
 *
 * @param {import('@wagmi/core').Config} config
 * @returns {Promise<void>}
 */
export function pickInstalledWallet(config) {
  return new Promise((resolve) => {
    const said = h('p', { class: 'wallet-said', role: 'status' });
    /** @type {{ name: string, icon?: string, connector: any }[]} */
    const wallets = config.connectors
      .filter(({ type, id }) => type === 'injected' && id !== 'injected')
      .map((connector) => ({ name: connector.name, icon: connector.icon, connector }));
    // Older wallets do not announce themselves. The browsers inside phone wallets are like that.
    if (wallets.length === 0 && 'ethereum' in window) {
      wallets.push({ name: 'Browser wallet', connector: injected() });
    }

    const choose = async (/** @type {(typeof wallets)[number]} */ { name, connector }) => {
      said.textContent = `Open ${name} and confirm. If it is locked, unlock it first.`;
      try {
        await connect(config, { connector, chainId: chain.id });
        list.close();
      } catch (error) {
        said.textContent = explain(error).text;
      }
    };
    const list = dialog({
      title: 'Connect a wallet',
      content: [
        notice({
          tone: 'warn',
          title: 'Phone wallets are not available right now',
          text: 'The service that connects them did not answer. Wallets in this browser still work.',
        }).element,
        wallets.length > 0
          ? h(
              'ul',
              { class: 'wallet-list', role: 'list' },
              wallets.map((wallet) =>
                h(
                  'li',
                  null,
                  h(
                    'button',
                    { type: 'button', onClick: () => choose(wallet) },
                    picture(wallet.icon),
                    wallet.name,
                  ),
                ),
              ),
            )
          : h('p', null, 'There is no wallet in this browser. Install one, or try again later.'),
        said,
      ],
      onClose() {
        list.element.remove();
        resolve();
      },
    });
    list.open();
  });
}
