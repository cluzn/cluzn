import './keys.css';
import { $, h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { formatDay, relativeTime } from '../../lib/time.js';
import { tellProblem } from '../../shell/wallet-panel.js';
import { button } from '../../ui/button.js';
import { checkbox } from '../../ui/checkbox.js';
import { copyButton } from '../../ui/copy-button.js';
import { dialog } from '../../ui/dialog.js';
import { field } from '../../ui/field.js';
import { notice } from '../../ui/notice.js';
import { table } from '../../ui/table.js';
import { toast } from '../../ui/toast.js';
import { wallet } from '../../wallet/index.js';
import { fillSlot } from '../parts.js';
import { walletButton } from './shared.js';

/** @typedef {{ id: string, name: string, prefix: string, scopes: string[], createdAt: string, lastUsedAt: string | null, revokedAt: string | null }} Key */

const yours = $('#yours');

// ------------------------------------------------------------------------------------ create

let busy = false;
const name = field({
  label: 'Name of the key',
  hint: 'For you only, for example the name of your agent.',
  attributes: { maxlength: 64, autocomplete: 'off' },
  onInput: () => name.update({ error: null }),
});
const prepare = checkbox({ label: 'It may also prepare transactions, without signing them' });
const create = walletButton({
  label: 'Create key',
  kind: 'primary',
  size: 52,
  onClick: () => void submit(),
});
const signInNote = h(
  'p',
  { class: 'small dim' },
  'You sign a message to prove that the wallet is yours. That costs nothing and moves nothing.',
);
/** The new key, for as long as this page is open. */
const fresh = h('div', { class: 'key-fresh', tabindex: -1, hidden: true });

/** @param {string} secret */
function showSecret(secret) {
  fresh.replaceChildren(
    notice({
      title: 'Copy your key now',
      text: 'It is shown only this once. We keep nothing that could bring it back.',
    }).element,
    h(
      'div',
      { class: 'key-secret' },
      h('code', null, secret),
      copyButton({ label: 'Copy key', text: () => secret }).element,
    ),
    h('div', null, button({ label: 'I have saved it', size: 44, onClick: hideSecret }).element),
  );
  fresh.hidden = false;
  fresh.focus();
}
function hideSecret() {
  fresh.replaceChildren();
  fresh.hidden = true;
}

/** @param {unknown} error */
function tell(error) {
  if (!(error instanceof ApiError)) return tellProblem(error);
  if (error.status === 401) wallet.sessionLost();
  toast({ tone: 'bad', text: error.message });
}

async function submit() {
  if (busy) return;
  const wanted = name.input.value.trim();
  if (wanted === '') {
    name.update({ error: 'Give the key a name first.' });
    name.input.focus();
    return;
  }
  busy = true;
  create.update({ busy: 'Creating' });
  try {
    if (wallet.get().status === 'wrongNetwork') await wallet.switchNetwork();
    await wallet.signIn();
    const { secret } = await api('/api/keys', {
      method: 'POST',
      body: { name: wanted, scopes: prepare.input.checked ? ['read', 'prepare'] : ['read'] },
    });
    showSecret(secret);
    name.input.value = '';
    prepare.update({ checked: false });
    await refresh();
  } catch (error) {
    await tell(error);
  } finally {
    busy = false;
    create.update({ busy: null });
  }
}

fillSlot(
  'create',
  fresh,
  h(
    'form',
    {
      class: 'flow key-form',
      onSubmit(/** @type {Event} */ event) {
        event.preventDefault();
        if (wallet.get().address) void submit();
      },
    },
    name.element,
    prepare.element,
    h('div', null, create.element),
    signInNote,
  ),
);

// -------------------------------------------------------------------------------------- list

/** @param {Key} key */
function askToRevoke({ id, name: called }) {
  const go = button({ label: 'Revoke key', kind: 'danger', size: 52, onClick: revoke });
  const keep = button({ label: 'Keep it', kind: 'quiet', size: 52, onClick: () => box.close() });
  const box = dialog({
    title: 'Revoke key',
    content: [
      h('p', null, h('bdi', null, called)),
      h('p', { class: 'dim' }, 'It stops working at once, and it cannot be brought back.'),
    ],
    actions: [go.element, keep.element],
    onClose: () => box.element.remove(),
  });
  async function revoke() {
    go.update({ busy: 'Revoking' });
    try {
      await api(`/api/keys/${id}`, { method: 'DELETE' });
      toast({ tone: 'done', text: 'Key revoked' });
      box.close();
      await refresh();
    } catch (error) {
      go.update({ busy: null });
      await tell(error);
    }
  }
  box.open();
}

/** @type {import('../../ui/table.js').Column<Key>[]} */
const columns = [
  { key: 'name', label: 'Name', cell: (key) => h('bdi', { class: 'key-name' }, key.name) },
  { key: 'prefix', label: 'Key', cell: (key) => h('code', null, `${key.prefix}…`) },
  {
    key: 'scopes',
    label: 'Scopes',
    cell: ({ scopes }) => (scopes.includes('prepare') ? 'Read and prepare' : 'Read'),
  },
  { key: 'created', label: 'Created', cell: (key) => formatDay(Date.parse(key.createdAt)) },
  {
    key: 'used',
    label: 'Last used',
    cell: ({ lastUsedAt }) => (lastUsedAt ? relativeTime(Date.parse(lastUsedAt)) : 'Never'),
  },
  {
    key: 'revoke',
    label: 'State',
    cell: (key) =>
      key.revokedAt
        ? `Revoked ${formatDay(Date.parse(key.revokedAt))}`
        : button({
            label: 'Revoke',
            kind: 'danger',
            size: 36,
            onClick: () => askToRevoke(key),
          }).element,
  },
];
const list = table({
  caption: 'Your API keys',
  columns,
  rows: /** @type {Key[]} */ ([]),
  empty: h('p', { class: 'dim' }, 'You have no key yet.'),
});
const problem = h('p', { class: 'dim', hidden: true });
fillSlot('keys', problem, list.element);

let turn = 0;
async function refresh() {
  turn += 1;
  const mine = turn;
  try {
    /** @type {{ keys: Key[] }} */
    const { keys } = await api('/api/keys');
    if (mine !== turn) return;
    problem.hidden = true;
    list.element.hidden = false;
    list.update({ rows: keys });
  } catch (error) {
    if (mine !== turn) return;
    if (error instanceof ApiError && error.status === 401) wallet.sessionLost();
    problem.textContent = `Your keys could not be loaded. ${/** @type {Error} */ (error).message}`;
    problem.hidden = false;
    list.element.hidden = true;
  }
  if (yours) yours.hidden = !wallet.get().signedIn;
}

/** @type {boolean | null} */
let wasSignedIn = null;
const onSession = () => {
  const { signedIn } = wallet.get();
  if (signedIn === wasSignedIn) return;
  wasSignedIn = signedIn;
  signInNote.hidden = signedIn;
  if (signedIn) void refresh();
  else {
    // Nothing of one person stays on the screen for the next one.
    turn += 1;
    hideSecret();
    list.update({ rows: [] });
    if (yours) yours.hidden = true;
  }
};
wallet.subscribe(({ signedIn }) => signedIn, onSession);
onSession();
