// One machine: waiting for its start, or running. The chain says which of both, and our server adds how
// to reach it.
import { live } from '../../chain/index.js';
import { cancelJob } from '../../chain/writes.js';
import { formatMinutes, runningTime } from '../../domain/compute.js';
import { sshCommand } from '../../domain/connection.js';
import { h } from '../../lib/dom.js';
import { ApiError } from '../../lib/http.js';
import { countdown, formatDate, fromChainSeconds, relativeTime } from '../../lib/time.js';
import { tellProblem } from '../../shell/wallet-panel.js';
import { button } from '../../ui/button.js';
import { copyButton } from '../../ui/copy-button.js';
import { icons } from '../../ui/icons.js';
import { keyValue } from '../../ui/key-value.js';
import { notice } from '../../ui/notice.js';
import { toast } from '../../ui/toast.js';
import { wallet } from '../../wallet/index.js';
import { openAction } from '../app/action.js';
import { keyed, walletButton } from '../app/shared.js';
import { stopMachine } from './machine-details.js';

/** @typedef {import('../../chain/desk.js').Job & { gpuName: string, details: import('./machine-details.js').Details | null }} Machine */

/** @param {Machine} job */
const openCancel = ({ id, minutesHeld, status }) => {
  const late = status === 'running';
  const title = late ? 'Get your minutes back' : 'Cancel the request';
  openAction({
    title,
    review: () => ({
      leaves: 'Nothing',
      returns: `${formatMinutes(minutesHeld)}, back in your order`,
      fee: 'None',
      contract: 'CluznCompute',
      note: late
        ? 'The operator did not settle this machine in time, so nothing is charged for it.'
        : 'Nothing was charged for this machine. You can ask for another one at any time.',
      done: late ? 'Your minutes are back' : 'Cancelled the request',
      steps: cancelJob(id, title),
    }),
  });
};

/** @param {Machine} job @param {() => void} onStopped */
function stopButton({ id }, onStopped) {
  const control = button({
    label: 'Stop the machine',
    kind: 'danger',
    async onClick() {
      control.update({ busy: 'Stopping' });
      try {
        if (wallet.get().status === 'wrongNetwork') await wallet.switchNetwork();
        await wallet.signIn();
        await stopMachine(id);
        toast({ tone: 'done', text: 'The machine will be stopped. Your minutes end now.' });
        onStopped();
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.status === 401) wallet.sessionLost();
          toast({ tone: 'bad', text: error.message });
        } else await tellProblem(error);
      } finally {
        control.update({ busy: null });
      }
    },
  });
  return keyed(`stop-${id}`, control);
}

/** @param {import('../../domain/connection.js').Connection} connection */
function connectionPart(connection) {
  const command = sshCommand(connection);
  return h(
    'div',
    { class: 'ssh' },
    h('p', { class: 'field-label' }, 'Connect with'),
    h('code', { class: 'ssh-command mono' }, command),
    copyButton({ label: 'Copy command', text: () => command }).element,
  );
}

/** What is missing before the command can be shown. @param {Machine} job @param {() => void} onSignedIn */
function noConnection({ id, details }, onSignedIn) {
  if (wallet.get().status === 'signedIn') {
    return h(
      'p',
      { class: 'line-note' },
      details
        ? 'The connection is not ready to show yet.'
        : 'Our server does not answer about this machine right now. We keep asking.',
    );
  }
  const control = walletButton({
    label: 'Sign in to see the connection',
    kind: 'primary',
    async onClick() {
      control.update({ busy: 'Waiting for wallet' });
      try {
        if (wallet.get().status === 'wrongNetwork') await wallet.switchNetwork();
        await wallet.signIn();
        onSignedIn();
      } catch (error) {
        await tellProblem(error);
      } finally {
        control.update();
      }
    },
  });
  return h('div', null, keyed(`sign-${id}`, control));
}

/** @param {Machine} job @param {{ waiting: string }} context */
function waitingPart(job, { waiting }) {
  const { details, requestedAt, minutesHeld } = job;
  const failed = details?.state === 'failed';
  const text = {
    ready: 'The machine answers. The operator confirms its start on the chain next.',
    provisioning: 'The machine is being prepared.',
    // Why it has to wait, for example behind other machines of the same wallet.
    requested: details?.problem ?? undefined,
  }[details?.state ?? ''];
  return [
    keyValue({
      rows: [
        { label: 'Asked for', value: relativeTime(fromChainSeconds(requestedAt)) },
        { label: 'Minutes held', value: formatMinutes(minutesHeld) },
      ],
    }).element,
    failed
      ? notice({
          tone: 'warn',
          title: 'This machine could not be started',
          text: `${details.problem ?? ''} Nothing was charged. You can cancel now, or wait until the operator tries again.`,
        }).element
      : h('p', { class: 'line-note' }, `${text ?? waiting} Nothing is charged before it runs.`),
    h(
      'div',
      { class: 'line-actions' },
      keyed(
        `cancel-${job.id}`,
        walletButton({ label: 'Cancel the request', onClick: () => openCancel(job) }),
      ),
    ),
  ];
}

/** @param {Machine} job @param {{ now: number, onChange: () => void }} context */
function runningPart(job, { now, onChange }) {
  const { details, startedAt, minutesHeld } = job;
  const { endsAt, isOver, canTakeBack } = runningTime(job, now);
  const stopping = details?.stopRequestedAt ?? null;
  const left = h('span');
  const stop =
    isOver || stopping ? () => {} : countdown(left, live.toLocal(endsAt), { onEnd: onChange });
  const used = Math.min(minutesHeld, Math.ceil((now - startedAt) / 60));
  const settleBy = formatDate(fromChainSeconds(endsAt + 86_400));
  /** @type {Node[]} */
  const parts = [
    keyValue({
      rows: [
        { label: 'Started', value: formatDate(fromChainSeconds(startedAt)) },
        ...(stopping
          ? [{ label: 'You stopped it', value: formatDate(stopping) }]
          : [
              {
                label: 'Time used',
                value: `${formatMinutes(used)} of ${formatMinutes(minutesHeld)}`,
              },
              { label: 'Time left', value: isOver ? 'None' : left },
            ]),
      ],
    }).element,
  ];
  if (canTakeBack) {
    parts.push(
      notice({
        title: 'The operator did not settle this machine in time',
        text: 'All minutes that were held for it are yours again.',
      }).element,
      h(
        'div',
        { class: 'line-actions' },
        keyed(
          `back-${job.id}`,
          walletButton({
            label: 'Get your minutes back',
            kind: 'primary',
            onClick: () => openCancel(job),
          }),
        ),
      ),
    );
  } else if (isOver || stopping) {
    parts.push(
      h(
        'p',
        { class: 'line-note' },
        `${stopping ? 'You do not pay for the time after you stopped it.' : 'The time is up.'} The operator settles the minutes next. If that does not happen by ${settleBy}, you can take all of them back.`,
      ),
    );
  } else {
    parts.push(
      details?.connection ? connectionPart(details.connection) : noConnection(job, onChange),
      h('div', { class: 'line-actions' }, stopButton(job, onChange)),
    );
  }
  return { parts, stop };
}

/**
 * @param {Machine} job
 * @param {{ now: number, waiting: string, onChange: () => void }} context onChange: something happened, so
 *   the machine has to be read again
 */
export function machineCard(job, context) {
  const runs = job.status === 'running';
  const { parts, stop } = runs
    ? runningPart(job, context)
    : { parts: waitingPart(job, context), stop: () => {} };
  const element = h(
    'article',
    { class: 'line-card', 'aria-label': `Machine ${job.id}` },
    h(
      'header',
      { class: 'line-head' },
      h('h3', null, `Machine ${job.id}`),
      h('p', { class: 'dim' }, `${job.gpuName}, from order ${job.orderId}`),
      h(
        'span',
        { class: 'job-mark', 'data-state': job.status },
        runs ? icons.running() : icons.requested(),
        runs ? 'Running' : 'Waiting',
      ),
    ),
    parts,
  );
  return { element, stop };
}
