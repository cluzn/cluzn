// The machines that wait, run or failed. What has to be signed on the chain is signed here, by the
// wallet of the operator, unless the worker does it by itself on a test network.
import { settleJob, startJob } from '../../chain/writes.js';
import { formatMinutes, runningTime } from '../../domain/compute.js';
import { isPort, isPublicHost, isUser, sshCommand } from '../../domain/connection.js';
import { h } from '../../lib/dom.js';
import { formatDate, relativeTime } from '../../lib/time.js';
import { address } from '../../ui/address.js';
import { button } from '../../ui/button.js';
import { copyButton } from '../../ui/copy-button.js';
import { dialog } from '../../ui/dialog.js';
import { empty } from '../../ui/empty.js';
import { field } from '../../ui/field.js';
import { icons } from '../../ui/icons.js';
import { keyValue } from '../../ui/key-value.js';
import { notice } from '../../ui/notice.js';
import { openAction } from '../app/action.js';
import { keyed } from '../app/shared.js';
import { post, press, writeDown } from './console-api.js';

/** @typedef {import('./console-api.js').ConsoleMachine} Machine */
/** @typedef {import('./console-api.js').Overview} Overview */
/** @typedef {{ mayOperate: boolean, reload: () => void, now: number }} Context now: seconds, the clock of the chain */

const WORDS = {
  requested: 'Waiting for the worker',
  provisioning: 'Being prepared',
  ready: 'Ready to start',
  started: 'Running',
  stopping: 'Stopping',
  settled: 'Settled',
  failed: 'Failed',
  cancelled: 'Cancelled',
};
const ICONS = {
  requested: icons.requested,
  provisioning: icons.requested,
  ready: icons.check,
  started: icons.running,
  stopping: icons.warn,
  settled: icons.check,
  failed: icons.bad,
  cancelled: icons.cross,
};

/** @param {Machine} machine @param {() => void} reload */
function openConnection({ jobId }, reload) {
  const read = () => {
    const { host, port, user } = {
      host: hostField.input.value.trim(),
      port: Number(portField.input.value),
      user: userField.input.value.trim(),
    };
    hostField.update({
      error: host === '' || isPublicHost(host) ? null : 'Enter a public IPv4 address or a name.',
    });
    portField.update({
      error:
        portField.input.value === '' || isPort(port) ? null : 'Enter a number from 1 to 65535.',
    });
    userField.update({
      error: user === '' || isUser(user) ? null : 'Use letters, digits, dots, - and _.',
    });
    return isPublicHost(host) && isPort(port) && isUser(user) ? { host, port, user } : null;
  };
  const draw = () => {
    const now = read();
    save.update({ disabled: now === null });
    preview.textContent = now ? sshCommand(now) : 'ssh -p port user@host';
  };
  const attributes = { autocomplete: 'off', autocapitalize: 'none', spellcheck: false };
  const hostField = field({ label: 'Address', attributes, onInput: () => draw() });
  const portField = field({
    label: 'Port',
    attributes: { ...attributes, inputmode: 'numeric' },
    onInput: () => draw(),
  });
  const userField = field({ label: 'User', attributes, value: 'root', onInput: () => draw() });
  const preview = h('code', { class: 'ssh-command mono' });
  const save = button({
    label: 'Save the connection',
    kind: 'primary',
    size: 52,
    onClick: () =>
      press(save, {
        busy: 'Saving',
        work: () => post(`/jobs/${jobId}/connection`, /** @type {object} */ (read())),
        done: `Saved the connection of job ${jobId}`,
        after() {
          box.close();
          reload();
        },
      }),
  });
  const cancel = button({ label: 'Cancel', kind: 'quiet', size: 52, onClick: () => box.close() });
  const box = dialog({
    title: `Connection of job ${jobId}`,
    content: [
      hostField.element,
      portField.element,
      userField.element,
      preview,
      h(
        'p',
        { class: 'dim small' },
        'Saved encrypted. Only the buyer sees it, and only once the job runs. The worker looks whether an SSH server answers there before the job can start.',
      ),
    ],
    actions: [save.element, cancel.element],
    onClose: () => box.element.remove(),
  });
  draw();
  box.open();
}

/** @param {Machine} machine @param {Context} context */
const openStartJob = ({ jobId, minutesHeld }, { reload }) =>
  openAction({
    title: 'Start the job',
    review: () => ({
      leaves: 'Nothing',
      returns: 'Nothing. You only pay the network fee.',
      fee: 'None',
      contract: 'CluznCompute',
      note: `The clock of the buyer starts now and runs for at most ${formatMinutes(minutesHeld)}. Settle the job within a day after it ends, or the buyer takes all minutes back.`,
      done: `Started job ${jobId}`,
      steps: startJob(BigInt(jobId)),
    }),
    afterwards: writeDown(reload),
  });

/** @param {Machine} machine @param {number} minutes @param {Context} context */
const openSettle = ({ jobId, minutesHeld }, minutes, { reload }) =>
  openAction({
    title: 'Settle the job',
    review: () => ({
      leaves: 'Nothing',
      returns: 'Nothing. You only pay the network fee.',
      fee: 'None',
      contract: 'CluznCompute',
      note: `The buyer is charged for ${formatMinutes(minutes)}. The other ${formatMinutes(minutesHeld - minutes)} go back into the order.`,
      done: `Settled job ${jobId}`,
      steps: settleJob(BigInt(jobId), minutes),
    }),
    afterwards: writeDown(reload),
  });

/** What has to happen next, and who does it. @param {Machine} machine @param {Context} context @returns {{ text: string, actions: Node[] }} */
function nextStep(machine, context) {
  const { jobId, state, provider, connected, minutesUsed, stoppedAt } = machine;
  const { mayOperate, reload } = context;
  const byHand = provider === 'manual';
  const noRole = mayOperate
    ? ''
    : ' Your wallet does not have OPERATOR_ROLE on CluznCompute, so it cannot sign this.';
  /** @param {string} key @param {string} label @param {{ busy: string, path: string, done: string, danger?: boolean }} options */
  const send = (key, label, { busy, path, done, danger }) => {
    const control = button({
      label,
      kind: danger ? 'danger' : 'secondary',
      onClick: () =>
        press(control, { busy, work: () => post(`/jobs/${jobId}/${path}`), done, after: reload }),
    });
    return keyed(`${key}-${jobId}`, control);
  };
  const stopped = () =>
    send('stopped', 'The machine is stopped', {
      busy: 'Saving',
      path: 'stopped',
      done: `Wrote down that the machine of job ${jobId} is stopped`,
    });

  if (state === 'provisioning' && byHand) {
    return {
      text: connected
        ? 'The worker tries to reach the machine. Correct the connection if this takes longer than a minute.'
        : 'Rent a machine with this image and key, and enter where it can be reached.',
      actions: [
        keyed(
          `connection-${jobId}`,
          button({
            label: connected ? 'Correct the connection' : 'Enter the connection',
            kind: 'primary',
            onClick: () => openConnection(machine, reload),
          }),
        ),
      ],
    };
  }
  if (state === 'ready') {
    return {
      text: `The machine answers.${noRole}`,
      actions: [
        keyed(
          `start-${jobId}`,
          button({
            label: 'Start the job',
            kind: 'primary',
            disabled: !mayOperate,
            onClick: () => openStartJob(machine, context),
          }),
        ),
      ],
    };
  }
  if (state === 'started') {
    return {
      text: 'It stops at its limit, or when the buyer stops it.',
      actions: [
        send('stop', 'Stop the machine', {
          busy: 'Stopping',
          path: 'stop',
          done: `Job ${jobId} will be stopped`,
          danger: true,
        }),
      ],
    };
  }
  if (state === 'stopping') {
    if (byHand && stoppedAt === null) {
      return {
        text: 'Stop this machine at your provider now, then say so here.',
        actions: [stopped()],
      };
    }
    if (minutesUsed === null) return { text: 'The worker stops the machine.', actions: [] };
    return {
      text: `The machine is stopped after ${formatMinutes(minutesUsed)}.${noRole}`,
      actions: [
        keyed(
          `settle-${jobId}`,
          button({
            label: 'Settle the job',
            kind: 'primary',
            disabled: !mayOperate,
            onClick: () => openSettle(machine, minutesUsed, context),
          }),
        ),
      ],
    };
  }
  if (state === 'failed') {
    const isDown = provider === null || stoppedAt !== null;
    const retry = send('retry', 'Try again', {
      busy: 'Saving',
      path: 'retry',
      done: `Job ${jobId} will be tried again`,
    });
    return {
      text: isDown
        ? 'Nothing was charged. The buyer sees the reason and can cancel.'
        : 'Its machine still has to be stopped before it can be tried again.',
      actions: isDown ? [retry] : byHand ? [stopped()] : [],
    };
  }
  return { text: 'The worker does the next step by itself.', actions: [] };
}

/** @param {Machine} machine @param {Context} context */
function jobCard(machine, context) {
  const { jobId, orderId, gpuName, buyer, state, minutesHeld, startedAt, problem, spec } = machine;
  const { text, actions } = nextStep(machine, context);
  const ends =
    startedAt !== null &&
    runningTime({ startedAt: startedAt / 1000, minutesHeld }, context.now).endsAt * 1000;
  return h(
    'article',
    { class: 'line-card', 'aria-label': `Job ${jobId}` },
    h(
      'header',
      { class: 'line-head' },
      h('h3', null, `Job ${jobId}`),
      h('p', { class: 'dim' }, `${gpuName}, order ${orderId}`),
      h('span', { class: 'job-mark', 'data-state': state }, ICONS[state](), WORDS[state]),
    ),
    keyValue({
      rows: [
        { label: 'Buyer', value: address({ value: buyer }).element },
        { label: 'Asked for', value: relativeTime(machine.requestedAt) },
        { label: 'Minutes held', value: formatMinutes(minutesHeld) },
        ...(ends
          ? [
              { label: 'Started', value: formatDate(/** @type {number} */ (startedAt)) },
              { label: 'Has to end by', value: formatDate(ends) },
              { label: 'Settle before', value: formatDate(ends + 86_400_000) },
            ]
          : []),
        ...(machine.stopRequestedAt
          ? [{ label: 'Stop asked for', value: formatDate(machine.stopRequestedAt) }]
          : []),
      ],
    }).element,
    spec &&
      h(
        'div',
        { class: 'ssh' },
        h('p', { class: 'field-label' }, 'Image'),
        h('code', { class: 'ssh-command mono' }, spec.image),
        h('p', { class: 'field-label' }, 'Public key of the buyer'),
        h('code', { class: 'ssh-command mono' }, spec.sshKey),
        copyButton({ label: 'Copy key', text: () => spec.sshKey }).element,
      ),
    problem && h('p', { class: 'line-note' }, `Reason: ${problem}`),
    h('p', { class: 'line-note' }, text),
    actions.length > 0 && h('div', { class: 'line-actions' }, actions),
  );
}

/** A worker says that it is there every half hour at least, and every minute while it works. */
const SILENT = 45 * 60_000;
const SILENT_AT_WORK = 5 * 60_000;

/** @param {Overview['worker']} worker @param {number} [time] */
export function workerNotice(worker, time = Date.now()) {
  if (!worker) {
    return notice({
      tone: 'warn',
      title: 'No worker has reported yet',
      text: 'New jobs appear here only while the worker runs. Start it on your own computer with "npm run worker".',
    }).element;
  }
  const silent = time - worker.seenAt > (worker.resting ? SILENT : SILENT_AT_WORK);
  if (silent) {
    return notice({
      tone: 'warn',
      title: 'The worker is silent',
      text: `It last reported ${relativeTime(worker.seenAt, time)}. Jobs do not move until it runs again.`,
    }).element;
  }
  const who = worker.automatic
    ? `Machines come from ${worker.provider}.`
    : 'Machines are started by hand.';
  const signs = worker.signs
    ? 'It starts and settles jobs by itself.'
    : 'It signs nothing: you start and settle jobs here.';
  return notice({ title: 'The worker runs', text: `${who} ${signs}` }).element;
}

/** @param {Overview['check']} check */
export function checkPart(check) {
  if (!check) return h('p', { class: 'dim small' }, 'The daily check has not run yet.');
  const { at, provider, differences } = check;
  if (differences.length === 0) {
    return h(
      'p',
      { class: 'dim small' },
      `Daily check on ${formatDate(at)}: ${provider}, database and chain agree.`,
    );
  }
  return notice({
    tone: 'warn',
    title: `The check on ${formatDate(at)} found ${differences.length} ${differences.length === 1 ? 'difference' : 'differences'}`,
    action: h(
      'ul',
      { class: 'plain-list' },
      differences.map(({ jobId, text }) => h('li', null, jobId ? `Job ${jobId}: ${text}` : text)),
    ),
  }).element;
}

/** @param {Machine[]} machines @param {Context} context */
export function jobList(machines, context) {
  if (machines.length === 0) {
    return empty({
      title: 'No open jobs',
      text: 'A machine that a buyer asked for appears here until it is settled.',
    }).element;
  }
  return h(
    'div',
    { class: 'line-list' },
    machines.map((machine) => jobCard(machine, context)),
  );
}
export { WORDS as JOB_WORDS };
