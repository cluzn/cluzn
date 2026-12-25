// Starting a machine: how long, which image, and the public key that may sign in. The settings go to our
// server first. Only their hash goes on the chain, and only when both sides worked out the same one.
import { requestJob } from '../../chain/writes.js';
import { formatMinutes } from '../../domain/compute.js';
import {
  IMAGES,
  PRIVATE_WARNING,
  checkImage,
  checkSshKey,
  hashSpec,
  looksPrivate,
  newSalt,
} from '../../domain/spec.js';
import { ApiError, api } from '../../lib/http.js';
import { field } from '../../ui/field.js';
import { select } from '../../ui/select.js';
import { PlainError } from '../../wallet/errors.js';
import { wallet } from '../../wallet/index.js';
import { SKIP } from '../../wallet/tx.js';
import { openAction } from '../app/action.js';
import { readWhole } from './whole.js';

const CUSTOM = 'custom';

/** Saves the settings, and stops when the server counts another hash than we do.
 * @param {{ image: string, sshKey: string, salt: string }} spec @returns {import('../../wallet/tx.js').Step} */
const saveSettings = (spec) => ({
  label: 'Save the settings',
  async prepare() {
    await wallet.signIn();
    let answer;
    try {
      answer = await api('/api/compute/specs', { method: 'POST', body: spec });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 401) wallet.sessionLost();
      throw new PlainError(error.message);
    }
    if (answer?.specHash !== hashSpec(spec)) {
      throw new PlainError(
        'The server saved something else than you entered. Nothing was sent. Load the page again and try once more.',
      );
    }
    return SKIP;
  },
  write() {
    throw new Error('There is nothing to send for this step');
  },
});

/**
 * @param {{ order: import('../../chain/desk.js').Order, gpuName: string, waiting: string }} machine waiting: how
 *   long it takes until somebody or something starts it
 */
export function openStart({ order, gpuName, waiting }) {
  let refresh = () => {};
  const salt = newSalt();
  const most = order.minutes.left;
  let image = 'pytorch';
  let warned = false;

  const time = field({
    label: 'Minutes to hold',
    hint: `You have ${most.toLocaleString('en-US')} left. The machine stops when these are used up, and you pay for what you used.`,
    attributes: { inputmode: 'numeric', autocomplete: 'off' },
    value: String(Math.min(60, most)),
    onInput: () => refresh(),
  });
  const custom = field({
    label: 'Name of the image',
    hint: 'A public image with Debian or Ubuntu inside, for example "ubuntu:24.04". We add an SSH server when it starts.',
    attributes: { autocomplete: 'off', autocapitalize: 'none', spellcheck: false },
    onInput: () => refresh(),
  });
  const images = select({
    label: 'Image',
    options: [
      ...Object.entries(IMAGES).map(([value, item]) => ({ value, label: item.label })),
      { value: CUSTOM, label: 'Another public image' },
    ],
    value: image,
    onChange(value) {
      image = value;
      refresh();
    },
  });
  const key = field({
    label: 'Your public SSH key',
    hint: 'One line that starts with ssh-ed25519, ssh-rsa or ecdsa. It is in a file that ends in .pub.',
    rows: 3,
    attributes: { autocomplete: 'off', autocapitalize: 'none', spellcheck: false },
    onInput(text) {
      const wasPrivate = looksPrivate(text);
      // Emptying the field can count as another change, and that must not take the warning away.
      if (wasPrivate) warned = true;
      else if (text.trim() !== '') warned = false;
      if (wasPrivate) {
        // Gone from the screen and from the memory of the page at once.
        key.input.value = '';
      }
      if (warned) key.update({ error: PRIVATE_WARNING });
      else {
        const checked = checkSshKey(text);
        key.update({ error: checked.ok || checked.reason === 'empty' ? null : checked.message });
      }
      refresh();
    },
  });

  /** Null while something is missing. */
  const read = () => {
    const { value: minutes, error } = readWhole(time.input.value, { most, unit: 'minutes' });
    time.update({ error });
    custom.element.hidden = image !== CUSTOM;
    const wanted = Object.hasOwn(IMAGES, image)
      ? /** @type {const} */ ({
          ok: true,
          value: IMAGES[/** @type {keyof typeof IMAGES} */ (image)].image,
        })
      : checkImage(custom.input.value);
    if (image === CUSTOM) {
      custom.update({ error: wanted.ok || wanted.reason === 'empty' ? null : wanted.message });
    }
    const sshKey = checkSshKey(key.input.value);
    if (minutes === null || !wanted.ok || !sshKey.ok) return null;
    return { minutes, spec: { image: wanted.value, sshKey: sshKey.value, salt } };
  };

  ({ refresh } = openAction({
    title: 'Start a machine',
    fields: [time.element, images.element, custom.element, key.element],
    review() {
      const now = read();
      if (!now) return null;
      const { minutes, spec } = now;
      return {
        leaves: 'Nothing',
        returns: `A ${gpuName} for up to ${formatMinutes(minutes)}`,
        fee: 'None',
        contract: 'CluznCompute',
        note: `${waiting} The minutes are held until then, and you can cancel at any time before the start. Minutes only count while the machine runs.`,
        done: 'Asked for the machine',
        steps: [
          saveSettings(spec),
          requestJob({ orderId: order.id, minutes, specHash: hashSpec(spec) }),
        ],
      };
    },
  }));
}
