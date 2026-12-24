import { client, live } from '../../chain/index.js';
import { readAccount, readStaking } from '../../chain/reads.js';
import { claim, stake, unstake } from '../../chain/writes.js';
import { $, h } from '../../lib/dom.js';
import { CLZN_DECIMALS, formatClzn, formatPercentBps, formatUsdg } from '../../lib/money.js';
import { formatDate, fromChainSeconds } from '../../lib/time.js';
import { amountField } from '../../ui/amount-field.js';
import { keyValue } from '../../ui/key-value.js';
import { panel } from '../../ui/panel.js';
import { segmented } from '../../ui/segmented.js';
import { stat } from '../../ui/stat.js';
import { fillSlot, split } from '../parts.js';
import { openAction } from './action.js';
import { account, onAccount, pausedNotice, setupConnectionNotice, walletButton } from './shared.js';

/** @typedef {{ all: Awaited<ReturnType<typeof readStaking>>, mine: import('../../chain/reads.js').Account | null, running: boolean }} Data */

/** @type {Data | null} */
let data = null;
let way = 'stake';

const amount = amountField({
  label: 'Amount',
  symbol: 'CLZN',
  decimals: CLZN_DECIMALS,
  onChange: () => draw(),
});
const paused = h('div');
const submit = walletButton({ label: 'Stake CLZN', kind: 'primary', size: 52, onClick: review });
const choice = segmented({
  label: 'What to do',
  value: way,
  options: [
    { value: 'stake', label: 'Stake' },
    { value: 'unstake', label: 'Unstake' },
  ],
  onChange(value) {
    way = value;
    amount.input.value = '';
    draw();
  },
});
const form = panel({
  content: [
    choice.element,
    paused,
    amount.element,
    h('p', { class: 'small dim' }, 'There is no waiting time. You can unstake at any moment.'),
    submit.element,
  ],
});

const total = stat({ label: 'Staked by everyone', value: null });
const own = stat({ label: 'Staked by you', value: null });
const share = stat({ label: 'Your share', value: null });
const stream = keyValue({ rows: [] });
const reward = stat({ label: 'USDG to claim', value: null });
const claimButton = walletButton({ label: 'Claim USDG', onClick: reviewClaim });
const facts = h(
  'div',
  { class: 'flow' },
  h('div', { class: 'stats' }, total.element, own.element, share.element),
  stream.element,
  h('div', { class: 'stats' }, reward.element),
  h('div', null, claimButton.element),
  h(
    'p',
    { class: 'dim small' },
    'Fees arrive when the protocol earns them, so there is no fixed rate and none is shown here.',
  ),
);

function draw() {
  const staking = way === 'stake';
  const mine = data?.mine ?? null;
  const stopped = staking && (data?.all.paused ?? false);
  amount.update({
    balance: mine && !stopped ? (staking ? mine.clzn : mine.staked) : null,
    balanceLabel: staking ? 'Balance' : 'Staked',
    disabled: stopped,
  });
  paused.replaceChildren(
    ...(stopped
      ? [
          pausedNotice(
            'New stakes are',
            'You can still unstake and claim everything that is yours.',
          ),
        ]
      : []),
  );
  paused.hidden = !stopped;
  submit.update({
    label: staking ? 'Stake CLZN' : 'Unstake CLZN',
    disabled: stopped || amount.value() === null,
  });
  claimButton.update({ disabled: !mine || mine.rewards === 0n });
}

function review() {
  const value = amount.value();
  if (value === null || !data?.mine) return;
  const text = formatClzn(value);
  if (way === 'stake') {
    openAction({
      title: 'Stake CLZN',
      review: () => ({
        leaves: text,
        returns: 'A share of the USDG that is paid out, until you unstake',
        fee: 'None',
        contract: 'CluznStaking',
        note: 'You get the same amount of CLZN back when you unstake.',
        done: `Staked ${text}`,
        steps: stake(value),
      }),
    });
  } else {
    openAction({
      title: 'Unstake CLZN',
      review: () => ({
        leaves: 'Nothing',
        returns: text,
        fee: 'None',
        contract: 'CluznStaking',
        note: 'USDG you have not claimed yet stays yours.',
        done: `Unstaked ${text}`,
        steps: unstake(value),
      }),
    });
  }
  amount.input.value = '';
  draw();
}

function reviewClaim() {
  const { rewards } = data?.mine ?? {};
  if (!rewards) return;
  const text = formatUsdg(rewards, { digits: 6 });
  openAction({
    title: 'Claim USDG',
    review: () => ({
      leaves: 'Nothing',
      returns: `At least ${text}`,
      fee: 'None',
      contract: 'CluznStaking',
      note: 'It grows with every second, so the exact amount is set when the transaction goes through.',
      done: 'Claimed your USDG',
      steps: claim(),
    }),
  });
}

/** @param {Data} now */
function streamRows({ all, running }) {
  if (!running) return [{ label: 'Paid to stakers', value: 'Nothing right now' }];
  return [
    { label: 'Paid to stakers', value: `${formatUsdg(all.perDay)} per day` },
    {
      label: 'Until',
      value:
        all.total === 0n ? 'Waits for the first staker' : formatDate(fromChainSeconds(all.end)),
    },
  ];
}

fillSlot('stake', split(form.element, facts));
setupConnectionNotice();
draw();

const part = live.show({
  element: /** @type {Element} */ ($('[data-slot="stake"]')),
  async read(now) {
    const who = account();
    const [all, mine] = await Promise.all([
      readStaking(client),
      who ? readAccount(client, who) : null,
    ]);
    // Without anybody staked the clock of the stream stands still.
    return { all, mine, running: all.perDay > 0n && (all.end > now || all.total === 0n) };
  },
  paint(/** @type {Data} */ next) {
    data = next;
    const { all, mine } = next;
    total.update({ value: formatClzn(all.total) });
    own.update({ value: mine && formatClzn(mine.staked) });
    share.update({
      value: mine && formatPercentBps(all.total === 0n ? 0n : (mine.staked * 10_000n) / all.total),
    });
    reward.update({ value: mine && formatUsdg(mine.rewards, { digits: 4 }) });
    stream.update({ rows: streamRows(next) });
    draw();
  },
});
onAccount(() => {
  data = data && { ...data, mine: null };
  for (const item of [own, share, reward]) item.update({ value: null });
  draw();
  part.refresh();
});
