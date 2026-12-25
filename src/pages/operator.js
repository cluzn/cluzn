import './app/line-card.css';
import './compute/compute.css';
import './operator/operator.css';
import { client, live } from '../chain/index.js';
import { readDesk, readRoles, readTreasury } from '../chain/desk.js';
import { readActive, readAgent, readWays } from '../chain/reads.js';
import { formatMinutes } from '../domain/compute.js';
import { $, $$, h } from '../lib/dom.js';
import { ApiError } from '../lib/http.js';
import { tellProblem } from '../shell/wallet-panel.js';
import { button } from '../ui/button.js';
import { notice } from '../ui/notice.js';
import { skeleton } from '../ui/skeleton.js';
import { table } from '../ui/table.js';
import { wallet } from '../wallet/index.js';
import { account, setupConnectionNotice, whenChanged } from './app/shared.js';
import { loadOverview } from './operator/console-api.js';
import { JOB_WORDS, checkPart, jobList, workerNotice } from './operator/jobs.js';
import { coveragePart, feesPart } from './operator/money.js';
import { pausePart } from './operator/pause.js';
import { pricesPart } from './operator/prices.js';
import { requestList } from './operator/requests.js';
import { fillSlot } from './parts.js';

/** @typedef {import('./operator/console-api.js').Overview} Overview */

/** How often the server is asked again while somebody looks. */
const EVERY = 20_000;

const sections = $$('.page-body > section');
/** @type {Overview | null} */
let overview = null;
/** The answer of another wallet must never be shown to this one. */
let visit = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

setupConnectionNotice();

// ------------------------------------------------------------------------------------ access

/** @param {import('../ui/notice.js').NoticeProps} props */
const showAccess = (props) => fillSlot('access', notice(props).element);

/** @param {boolean} isOpen */
function setOpen(isOpen) {
  for (const section of sections) /** @type {HTMLElement} */ (section).hidden = !isOpen;
  /** @type {HTMLElement} */ ($('[data-slot="access"]')).hidden = isOpen;
}

const connect = button({
  label: 'Connect wallet',
  kind: 'primary',
  onClick: () => void wallet.connect(),
});
const signIn = button({
  label: 'Sign in',
  kind: 'primary',
  async onClick() {
    signIn.update({ busy: 'Waiting for wallet' });
    try {
      if (wallet.get().status === 'wrongNetwork') await wallet.switchNetwork();
      await wallet.signIn();
    } catch (error) {
      await tellProblem(error);
    } finally {
      signIn.update({ busy: null });
    }
  },
});

/** Shows what is missing before anything of the console is asked for. */
function enter() {
  visit += 1;
  clearTimeout(timer);
  overview = null;
  painted.reset();
  setOpen(false);
  const { status } = wallet.get();
  if (!account()) {
    showAccess({
      title: 'Connect an operator wallet',
      text: 'This console opens only for the wallets that run Cluzn.',
      action: connect.element,
    });
    return;
  }
  if (status !== 'signedIn') {
    showAccess({
      title: 'Sign in to open the console',
      text: 'You sign a message that proves the wallet is yours. That costs nothing and moves nothing.',
      action: signIn.element,
    });
    return;
  }
  showAccess({ title: 'Opening the console' });
  void reload();
}

async function reload() {
  clearTimeout(timer);
  if (wallet.get().status !== 'signedIn') return;
  const mine = visit;
  try {
    const answer = await loadOverview();
    if (mine !== visit) return;
    const isFirst = overview === null;
    overview = answer;
    if (isFirst) {
      for (const slot of ['requests', 'jobs', 'prices', 'coverage', 'fees', 'pause']) {
        fillSlot(slot, skeleton({ like: 'text', rows: 3 }).element);
      }
      setOpen(true);
    }
    part.refresh();
  } catch (error) {
    if (mine !== visit) return;
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) {
      // The change of the state leads back to the sign-in.
      wallet.sessionLost();
      return;
    }
    if (error.status === 403) {
      setOpen(false);
      showAccess({
        tone: 'warn',
        title: 'This wallet does not run Cluzn',
        text: 'The console opens only for operator wallets. Switch to one of them in your wallet.',
      });
      return;
    }
    if (overview === null) {
      showAccess({
        tone: 'bad',
        title: 'The console could not be opened',
        text: `${error.message} We keep trying by ourselves.`,
      });
    } else console.warn('The console could not be read again', error);
  }
  timer = setTimeout(() => (document.hidden ? undefined : void reload()), EVERY);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && overview !== null) void reload();
});

// ----------------------------------------------------------------------------------- content

/**
 * @typedef {object} Data
 * @property {Overview} overview
 * @property {import('../chain/desk.js').Desk} desk
 * @property {import('../chain/desk.js').Treasury} treasury
 * @property {Record<import('../chain/desk.js').Role, boolean>} roles
 * @property {import('../chain/reads.js').Ways} ways
 * @property {[string, import('./operator/requests.js').AgentFacts][]} agents
 * @property {number} minute
 */

const painted = whenChanged((/** @type {Data} */ data) => {
  const { desk, treasury, roles, ways, agents } = data;
  const { requests, proposals, machines, finished, worker, check } = data.overview;
  const now = live.now();
  const again = () => void reload();
  fillSlot(
    'requests',
    requestList(requests, {
      agents: new Map(agents),
      ways,
      mayGrant: roles.sponsor,
      reload: again,
    }),
  );
  fillSlot(
    'jobs',
    workerNotice(worker),
    jobList(machines, { mayOperate: roles.operator, reload: again, now }),
    ...(finished.length > 0 ? [finishedJobs(finished)] : []),
    checkPart(check),
  );
  fillSlot(
    'prices',
    ...pricesPart(proposals, {
      gpus: desk.gpus,
      now,
      mayPrice: roles.price,
      mayAdd: roles.gpu,
      reload: again,
    }),
  );
  fillSlot('coverage', ...coveragePart(treasury));
  fillSlot('fees', ...feesPart(treasury, { now, reload: again }));
  fillSlot(
    'pause',
    ...pausePart({
      mayPause: roles.guardian,
      guarded: treasury.guarded,
      reload: again,
    }).filter((item) => item instanceof Node),
  );
});

/** @param {import('./operator/console-api.js').ConsoleMachine[]} rows */
const finishedJobs = (rows) =>
  table({
    caption: 'The last jobs that are over',
    columns: [
      { key: 'job', label: 'Job', cell: ({ jobId, gpuName }) => `${jobId}, ${gpuName}` },
      { key: 'state', label: 'Result', cell: ({ state }) => JOB_WORDS[state] },
      {
        key: 'used',
        label: 'Used',
        numeric: true,
        cell: ({ minutesUsed }) => (minutesUsed === null ? 'None' : formatMinutes(minutesUsed)),
      },
      {
        key: 'held',
        label: 'Held',
        numeric: true,
        cell: ({ minutesHeld }) => formatMinutes(minutesHeld),
      },
    ],
    rows,
  }).element;

const part = live.show({
  element: /** @type {Element} */ ($('.page-body')),
  async read(now) {
    const who = account();
    const known = overview;
    if (!who || !known) return null;
    const [desk, treasury, roles, ways, agents] = await Promise.all([
      readDesk(client),
      readTreasury(client),
      readRoles(client, who),
      readWays(client, now),
      Promise.all(
        known.requests.map(async ({ agentId }) => {
          const id = BigInt(agentId);
          const [found, active] = await Promise.all([
            readAgent(client, id),
            readActive(client, id),
          ]);
          return /** @type {[string, import('./operator/requests.js').AgentFacts]} */ ([
            agentId,
            { agent: found?.agent ?? null, hasLine: active.starter },
          ]);
        }),
      ),
    ]);
    // The clock moves, although nothing else changed.
    return { overview: known, desk, treasury, roles, ways, agents, minute: Math.floor(now / 60) };
  },
  paint(data) {
    if (data && overview !== null) painted.show(data);
  },
  fail() {
    if (overview === null) return;
    for (const slot of ['requests', 'jobs', 'prices', 'coverage', 'fees', 'pause']) {
      fillSlot(
        slot,
        h('p', { class: 'dim' }, 'The chain could not be read. We keep trying by ourselves.'),
      );
    }
  },
});

wallet.subscribe(({ status, address }) => `${status === 'signedIn'}:${address}`, enter);
enter();
