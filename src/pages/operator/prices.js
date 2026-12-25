// Prices: what the worker proposes, what stands on the chain, and models that are not there yet.
import { addGpu, setPrice } from '../../chain/writes.js';
import { GPU_MODELS } from '../../config/gpus.js';
import { PRICE_COOLDOWN, priceRange } from '../../domain/compute.js';
import { h } from '../../lib/dom.js';
import { USDG_DECIMALS, formatPercentBps, formatUsdg, toInputText } from '../../lib/money.js';
import { formatDate, fromChainSeconds, relativeTime } from '../../lib/time.js';
import { amountField } from '../../ui/amount-field.js';
import { button } from '../../ui/button.js';
import { checkbox } from '../../ui/checkbox.js';
import { empty } from '../../ui/empty.js';
import { select } from '../../ui/select.js';
import { table } from '../../ui/table.js';
import { openAction } from '../app/action.js';
import { keyed } from '../app/shared.js';
import { post, press, writeDown } from './console-api.js';

/** @typedef {import('../../chain/desk.js').DeskGpu} Gpu */
/** @typedef {import('./console-api.js').Overview['proposals'][number]} Proposal */
/** @typedef {{ gpus: Gpu[], now: number, mayPrice: boolean, mayAdd: boolean, reload: () => void }} Context now: seconds */

const RANGE_NOTE =
  'One change can be at most 25%, and there is one an hour. Orders that were bought before keep their price.';

/** Why the contract would refuse this price now, or null. @param {Gpu} gpu @param {bigint} price @param {number} now */
export function whyNotPrice({ price: current, changedAt }, price, now) {
  if (price === current) return null;
  const { least, most } = priceRange(current);
  if (price < least || price > most) {
    return `The price can go from ${formatUsdg(least, { digits: 6 })} to ${formatUsdg(most, { digits: 6 })} in one step.`;
  }
  const next = changedAt + PRICE_COOLDOWN / 1000;
  return now < next
    ? `It was changed ${relativeTime(fromChainSeconds(changedAt))}. The next change is possible at ${formatDate(fromChainSeconds(next))}.`
    : null;
}

/** @param {Gpu} gpu @param {Context} context @param {bigint} [proposed] */
function openPrice(gpu, { now, reload }, proposed) {
  let refresh = () => {};
  const amount = amountField({
    label: 'Price of an hour',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balanceLabel: '',
    hint: RANGE_NOTE,
    onChange: () => refresh(),
  });
  amount.input.value = toInputText(proposed ?? gpu.price, USDG_DECIMALS);
  amount.update();
  const onSale = checkbox({
    label: 'On sale',
    checked: proposed === undefined ? gpu.enabled : true,
    onChange: () => refresh(),
  });
  ({ refresh } = openAction({
    title: 'Set the price',
    fields: [amount.element, onSale.element],
    review() {
      const price = amount.value();
      const reason = price === null ? null : whyNotPrice(gpu, price, now);
      amount.fail(reason);
      if (price === null || reason) return null;
      const enabled = onSale.input.checked;
      return {
        leaves: 'Nothing',
        returns: `${gpu.name} at ${formatUsdg(price, { digits: 4 })} an hour, ${enabled ? 'on sale' : 'not on sale'}`,
        fee: 'None',
        contract: 'CluznCompute',
        note:
          price === gpu.price
            ? 'The price stays the same. Sending it again keeps it valid for another 24 hours.'
            : `It was ${formatUsdg(gpu.price, { digits: 4 })}. The new price is valid for 24 hours.`,
        done: `Set the price of ${gpu.name}`,
        steps: setPrice({ gpuId: gpu.id, name: gpu.name, price, enabled }),
      };
    },
    afterwards: writeDown(reload),
  }));
}

/** @param {Context} context */
function openAdd({ gpus, reload }) {
  let refresh = () => {};
  const free = GPU_MODELS.filter(({ name }) => !gpus.some((gpu) => gpu.name === name));
  let name = free[0].name;
  const model = select({
    label: 'Model',
    options: free.map((item) => ({ value: item.name, label: `${item.name}, ${item.memory} GB` })),
    value: name,
    onChange(value) {
      name = value;
      refresh();
    },
  });
  const amount = amountField({
    label: 'Price of an hour',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balanceLabel: '',
    hint: 'Look twice: later it can only move by 25% an hour.',
    onChange: () => refresh(),
  });
  ({ refresh } = openAction({
    title: 'Add a GPU',
    fields: [model.element, amount.element],
    review() {
      const price = amount.value();
      if (price === null) return null;
      return {
        leaves: 'Nothing',
        returns: `${name} at ${formatUsdg(price, { digits: 4 })} an hour, on sale at once`,
        fee: 'None',
        contract: 'CluznCompute',
        note: 'Buyers can lock this price right away. A model can be taken off sale later, but not removed.',
        done: `Added ${name}`,
        steps: addGpu(name, price),
      };
    },
    afterwards: writeDown(reload),
  }));
}

/** @param {Proposal[]} proposals @param {Context} context */
function proposalTable(proposals, context) {
  const { gpus, mayPrice, reload } = context;
  /** @param {Proposal} proposal */
  const actions = (proposal) => {
    const gpu = gpus.find(({ id }) => String(id) === proposal.gpuId);
    const dismiss = button({
      label: 'Dismiss',
      size: 36,
      onClick: () =>
        press(dismiss, {
          busy: 'Dismissing',
          work: () => post(`/proposals/${proposal.id}/dismiss`),
          done: `Dismissed the price of ${proposal.gpuName}`,
          after: reload,
        }),
    });
    return h(
      'span',
      { class: 'table-actions' },
      keyed(
        `send-${proposal.id}`,
        button({
          label: 'Review and send',
          size: 36,
          kind: 'primary',
          disabled: !gpu || !mayPrice,
          onClick: () => gpu && openPrice(gpu, context, BigInt(proposal.proposed)),
        }),
      ),
      keyed(`dismiss-${proposal.id}`, dismiss),
    );
  };
  return table({
    caption: 'Proposed prices',
    columns: [
      { key: 'gpu', label: 'Model', cell: (/** @type {Proposal} */ { gpuName }) => gpuName },
      {
        key: 'now',
        label: 'Now',
        numeric: true,
        cell: ({ current }) => formatUsdg(BigInt(current), { digits: 4 }),
      },
      {
        key: 'next',
        label: 'Proposed',
        numeric: true,
        cell: ({ proposed }) => formatUsdg(BigInt(proposed), { digits: 4 }),
      },
      {
        key: 'offer',
        label: 'Costs us',
        numeric: true,
        cell: ({ offer }) => formatUsdg(BigInt(offer), { digits: 4 }),
      },
      {
        key: 'margin',
        label: 'Margin',
        numeric: true,
        cell: ({ marginBps }) => formatPercentBps(marginBps),
      },
      { key: 'actions', label: 'Decide', cell: actions },
    ],
    rows: proposals,
  }).element;
}

/** @param {Proposal[]} proposals @param {Context} context */
export function pricesPart(proposals, context) {
  const { gpus, now, mayPrice, mayAdd } = context;
  const add = keyed(
    'add-gpu',
    button({
      label: 'Add a GPU',
      disabled: !mayAdd || gpus.length >= GPU_MODELS.length,
      onClick: () => openAdd(context),
    }),
  );
  return [
    proposals.length > 0
      ? proposalTable(proposals, context)
      : h(
          'p',
          { class: 'dim' },
          'No proposal waits. The worker makes them when a provider is connected, and nothing is sent without you.',
        ),
    h('h3', { class: 'part-title' }, 'Prices on the chain'),
    gpus.length === 0
      ? empty({
          title: 'No GPU has been added yet',
          text: 'Buyers see nothing to buy until the first one has a price.',
        }).element
      : table({
          caption: 'Prices on the chain',
          columns: [
            { key: 'gpu', label: 'Model', cell: (/** @type {Gpu} */ { name }) => name },
            {
              key: 'price',
              label: 'Per hour',
              numeric: true,
              cell: ({ price }) => formatUsdg(price, { digits: 4 }),
            },
            {
              key: 'state',
              label: 'State',
              cell: ({ enabled, updatedAt }) =>
                !enabled ? 'Not on sale' : now - updatedAt > 86_400 ? 'Too old to buy' : 'On sale',
            },
            {
              key: 'updated',
              label: 'Confirmed',
              numeric: true,
              cell: ({ updatedAt }) => relativeTime(fromChainSeconds(updatedAt)),
            },
            {
              key: 'actions',
              label: 'Change',
              cell: (gpu) =>
                keyed(
                  `price-${gpu.id}`,
                  button({
                    label: 'Set the price',
                    size: 36,
                    disabled: !mayPrice,
                    onClick: () => openPrice(gpu, context),
                  }),
                ),
            },
          ],
          rows: gpus,
        }).element,
    !mayPrice &&
      h(
        'p',
        { class: 'line-note' },
        'Your wallet does not have PRICE_ROLE on CluznCompute, so it cannot set prices.',
      ),
    h('div', null, add),
  ].filter((item) => item instanceof Node);
}
