// Registering an agent, and the optional second step: a wallet of its own that signs for it.
import { isAddress } from 'viem';
import { acceptWallet, proposeWallet, register } from '../../chain/writes.js';
import { h } from '../../lib/dom.js';
import { address, shorten } from '../../ui/address.js';
import { field } from '../../ui/field.js';
import { icons } from '../../ui/icons.js';
import { keyValue } from '../../ui/key-value.js';
import { panel } from '../../ui/panel.js';
import { split } from '../parts.js';
import { openAction } from './action.js';
import { account, keyed, pausedNotice, sameAccount, walletButton } from './shared.js';

/** @typedef {import('../../chain/reads.js').Agent} Agent */

const bytes = (/** @type {string} */ text) => new TextEncoder().encode(text).length;

/** What the registry accepts, in the words of the visitor. @param {string} text */
const nameError = (text) => (bytes(text) > 48 ? 'This name is too long. 48 letters fit.' : null);
/** @param {string} text */
function linkError(text) {
  if (text === '') return null;
  if (!/^(https|ipfs):\/\/\S+$/.test(text)) return 'Start with https:// or ipfs://.';
  return bytes(text) > 256 ? 'This link is too long. 256 characters fit.' : null;
}

function registerForm() {
  let paused = false;
  const name = field({
    label: 'Agent name',
    hint: 'Public, and shown on the board. The owner can change it later.',
    attributes: { autocomplete: 'off', maxlength: 48 },
    onInput: () => update(),
  });
  const link = field({
    label: 'Link to more about it (optional)',
    hint: 'A web or IPFS address of a metadata file.',
    attributes: {
      type: 'url',
      maxlength: 256,
      inputmode: 'url',
      autocomplete: 'off',
      placeholder: 'https://',
    },
    onInput: () => update(),
  });
  const read = () => ({ name: name.input.value.trim(), link: link.input.value.trim() });
  const stopped = h('div');
  const submit = walletButton({
    label: 'Register agent',
    kind: 'primary',
    size: 52,
    onClick() {
      const now = read();
      openAction({
        title: 'Register agent',
        review: () => ({
          leaves: 'Nothing',
          returns: `${now.name} with its own number, owned by your wallet`,
          fee: 'None',
          contract: 'CluznRegistry',
          note: 'The name, the link and every loan are public and stay on the chain.',
          done: `Registered ${now.name}`,
          steps: register(now.name, now.link),
        }),
      });
    },
  });
  const element = panel({
    title: 'Register an agent',
    content: [stopped, name.element, link.element, submit.element],
  }).element;

  /** @param {{ paused: boolean }} [change] */
  function update(change) {
    if (change) paused = change.paused;
    const now = read();
    const errors = [nameError(now.name), linkError(now.link)];
    name.update({ error: errors[0] });
    link.update({ error: errors[1] });
    stopped.hidden = !paused;
    stopped.replaceChildren(
      ...(paused
        ? [
            pausedNotice(
              'New agents are',
              'Agents that are registered can still repay and close lines.',
            ),
          ]
        : []),
    );
    submit.update({ disabled: paused || now.name === '' || errors.some(Boolean) });
  }
  update();
  return { element, update };
}

/** @type {Map<bigint, { element: HTMLElement, update: (agent: Agent) => void }>} */
const movers = new Map();
/** Kept, so that an address that is being typed survives when the card is painted again.
 * @param {Agent} agent */
function moveSigning(agent) {
  let mover = movers.get(agent.id);
  if (mover) mover.update(agent);
  else {
    mover = createMover(agent);
    movers.set(agent.id, mover);
  }
  return mover.element;
}

/** The second step. @param {Agent} initial */
function createMover(initial) {
  let agent = initial;
  const target = field({
    label: 'Address of the agent wallet',
    hint: 'A wallet that no agent uses yet.',
    attributes: { autocomplete: 'off', spellcheck: 'false', placeholder: '0x', maxlength: 42 },
    onInput: () => update(),
  });
  target.input.classList.add('mono');
  target.input.dataset.key = `target-${agent.id}`;
  const submit = walletButton({
    label: 'Propose this wallet',
    onClick() {
      const next = /** @type {`0x${string}`} */ (target.input.value.trim());
      openAction({
        title: 'Propose the agent wallet',
        review: () => ({
          leaves: 'Nothing',
          returns: 'Nothing yet. The new wallet has to accept first.',
          fee: 'None',
          contract: 'CluznRegistry',
          note: `After ${shorten(next)} accepted, only that wallet can draw for ${agent.name}. You stay the owner and can propose another wallet at any time.`,
          done: `Proposed ${shorten(next)}`,
          steps: proposeWallet(agent.id, next),
        }),
      });
    },
  });
  /** @param {Agent} [next] */
  function update(next = agent) {
    agent = next;
    const text = target.input.value.trim();
    const valid = isAddress(text, { strict: false });
    const same = valid && sameAccount(text, agent.wallet);
    target.update({
      error: same
        ? 'This wallet signs for the agent already.'
        : text.length >= 42 && !valid
          ? 'This is not an address.'
          : null,
    });
    submit.update({ disabled: !valid || same });
  }
  update();
  const element = h(
    'details',
    { class: 'line-more agent-move' },
    h(
      'summary',
      { 'data-key': `move-${agent.id}` },
      'Let another wallet sign for it',
      icons.down(),
    ),
    h(
      'div',
      { class: 'flow' },
      h(
        'p',
        { class: 'dim' },
        'Optional. An agent that borrows by itself needs its own key. With this step it never holds the key of your owner wallet.',
      ),
      h(
        'ol',
        { class: 'agent-steps' },
        h('li', null, 'Stay connected with the owner wallet and propose the address here.'),
        h('li', null, 'Connect the new wallet, come back to this page and accept.'),
      ),
      target.element,
      h('div', null, submit.element),
    ),
  );
  return { element, update };
}

/** @param {Agent} agent */
function agentCard(agent) {
  const who = account();
  const isOwner = sameAccount(agent.owner, who);
  const signs = sameAccount(agent.wallet, who);
  const asked = sameAccount(agent.pendingWallet, who);
  const accept = () =>
    openAction({
      title: 'Accept signing',
      review: () => ({
        leaves: 'Nothing',
        returns: `This wallet signs for ${agent.name}`,
        fee: 'None',
        contract: 'CluznRegistry',
        note: 'From then on this wallet draws the loans, and it receives the USDG. The owner can move signing to another wallet later.',
        done: `This wallet signs for ${agent.name}`,
        steps: acceptWallet(agent.id),
      }),
    });
  const person = (/** @type {string} */ value) =>
    h('span', null, address({ value }).element, sameAccount(value, who) ? ' (you)' : '');
  return h(
    'article',
    { class: 'agent-card', 'aria-label': agent.name },
    h('header', null, h('h3', null, agent.name), h('p', { class: 'dim' }, `Agent ${agent.id}`)),
    agent.blocked &&
      h('p', { class: 'line-note' }, 'This agent is blocked. It can repay, but not borrow.'),
    !agent.active &&
      h('p', { class: 'line-note' }, 'This agent is switched off. It can repay, but not borrow.'),
    keyValue({
      rows: [
        { label: 'Owner', value: person(agent.owner) },
        { label: 'Signs for it', value: person(agent.wallet) },
        ...(agent.pendingWallet
          ? [{ label: 'Asked to sign', value: person(agent.pendingWallet) }]
          : []),
        { label: 'Counted loans', value: String(agent.repaid) },
        { label: 'Defaults', value: String(agent.defaults) },
        { label: 'Score', value: String(agent.score) },
      ],
    }).element,
    asked &&
      h(
        'div',
        { class: 'flow' },
        h(
          'p',
          null,
          `The owner asked this wallet to sign for ${agent.name}. Accept only if you know the owner.`,
        ),
        h(
          'div',
          null,
          keyed(
            `accept-${agent.id}`,
            walletButton({ label: 'Accept signing', kind: 'primary', onClick: accept }),
          ),
        ),
      ),
    isOwner &&
      agent.pendingWallet &&
      !asked &&
      h(
        'p',
        { class: 'line-note' },
        `${shorten(agent.pendingWallet)} has not accepted yet. Connect that wallet and open this page with it. Until then ${signs ? 'your wallet' : shorten(agent.wallet)} keeps signing.`,
      ),
    isOwner && moveSigning(agent),
  );
}

export function agentSection() {
  const form = registerForm();
  const cards = h('div', { class: 'line-list' });
  const aside = h('p', { class: 'dim' });
  const forms = split(
    form.element,
    h(
      'p',
      { class: 'dim' },
      'The wallet that registers becomes the owner and signs for the agent. You can hand signing to a separate agent wallet afterwards.',
    ),
  );
  const element = h('div', { class: 'flow' }, cards, aside, forms);
  /** @param {{ agents: Agent[], paused: boolean, who: string | null }} data */
  const update = ({ agents, paused, who }) => {
    cards.hidden = agents.length === 0;
    cards.replaceChildren(...agents.map(agentCard));
    const signing = agents.find(({ wallet }) => sameAccount(wallet, who));
    forms.hidden = Boolean(signing);
    aside.hidden = !signing;
    aside.textContent = signing
      ? 'A wallet signs for one agent only. To register another one, connect another wallet, or let a separate wallet sign for this one first.'
      : '';
    form.update({ paused });
  };
  update({ agents: [], paused: false, who: null });
  return { element, update };
}
