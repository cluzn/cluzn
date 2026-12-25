// Machines from Runpod, through the REST API v2 (https://docs.runpod.io/api-reference-v2, read in
// December 2026). Version 1 was switched off in November 2026.
import { GPU_MODELS, findModel } from '../../src/config/gpus.js';
import { isConnection } from '../../src/domain/connection.js';
import { DISK, READY_PATIENCE, START_PATIENCE } from './config.js';
import { ProviderError, Refusal, createCaller, createNames, toUnits } from './provider.js';

const URL = 'https://api.runpod.io/v2';
const MOST_PAGES = 20;

/** Most images have no SSH server. This installs one where apt exists, and starts it with the key of the
 * buyer. The key is only ever read as a value, never as a part of this text. */
const START = [
  'if ! command -v sshd >/dev/null; then',
  'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-server; fi',
  '; mkdir -p /run/sshd ~/.ssh && chmod 700 ~/.ssh',
  '&& printf "%s\\n" "$PUBLIC_KEY" > ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys',
  '&& ssh-keygen -A',
  '&& exec "$(command -v sshd)" -D -e -o PasswordAuthentication=no',
].join(' ');

/**
 * @param {{ key: string, chainId: number, now?: () => number, fetcher?: typeof fetch }} options
 * @returns {import('./provider.js').Provider}
 */
export function createRunpod({ key, chainId, now = Date.now, fetcher }) {
  const call = createCaller({ name: 'Runpod', url: URL, key, fetcher });
  const names = createNames(chainId);
  const sells = (/** @type {string} */ gpuName) => Boolean(findModel(gpuName)?.runpod);

  const list = async () => {
    const found = [];
    let cursor = '';
    for (let page = 0; page < MOST_PAGES; page += 1) {
      const answer = await call('GET', `/pods${cursor && `?cursor=${encodeURIComponent(cursor)}`}`);
      for (const { id, name, status, createdAt } of answer?.pods ?? []) {
        const jobId = names.read(name);
        if (jobId !== null && status !== 'TERMINATED') {
          found.push({ id: String(id), jobId, createdAt: Date.parse(createdAt) || null });
        }
      }
      if (!answer?.pagination?.hasNextPage) return found;
      cursor = answer.pagination.nextCursor;
    }
    // Half a list would look like machines that do not exist.
    throw new ProviderError('Runpod', 'GET /pods');
  };

  return {
    name: 'runpod',
    automatic: true,
    sells,
    list,

    async listOffers() {
      const { gpus = [] } = (await call('GET', '/catalog/gpus')) ?? {};
      return GPU_MODELS.flatMap(({ name, runpod }) => {
        const type = gpus.find((/** @type {any} */ { id }) => id === runpod);
        const price = type?.secure ? toUnits(type.price?.secure) : null;
        return runpod && price !== null ? [{ gpuName: name, price }] : [];
      });
    },

    async create({ jobId, gpuName, image, sshKey }, minutes) {
      const known = (await list()).find((machine) => machine.jobId === jobId);
      if (known) return known.id;
      const type = findModel(gpuName)?.runpod;
      if (!type) throw new Refusal(`We cannot rent a ${gpuName} right now.`);
      try {
        const pod = await call('POST', '/pods', {
          name: names.of(jobId),
          image,
          cloud: 'SECURE',
          gpu: { id: type, count: 1 },
          disk: DISK,
          ports: ['22/tcp'],
          env: { PUBLIC_KEY: sshKey, SSH_PUBLIC_KEY: sshKey },
          startSsh: true,
          entrypoint: ['bash', '-c'],
          cmd: [START],
          // The last line of defence, for the day when this worker does not run at all.
          stopAt: new Date(
            now() + START_PATIENCE + READY_PATIENCE + minutes * 60_000,
          ).toISOString(),
        });
        return String(pod.id);
      } catch (error) {
        const { status = 0 } = /** @type {ProviderError} */ (error);
        // These are answers, not accidents: no machine was made, and asking again changes nothing.
        if ([400, 409, 422].includes(status)) {
          throw new Refusal(
            `No ${gpuName} is free at our provider right now, or it does not know the image.`,
          );
        }
        throw error;
      }
    },

    async status(id) {
      let pod;
      try {
        pod = await call('GET', `/pods/${encodeURIComponent(id)}`);
      } catch (error) {
        if (/** @type {ProviderError} */ (error).status === 404) return { state: 'gone' };
        throw error;
      }
      if (pod.status === 'TERMINATED') return { state: 'gone' };
      if (pod.status === 'EXITED') return { state: 'stopped' };
      if (pod.status === 'ERROR') return { state: 'broken' };
      const direct = pod.ssh?.direct;
      const connection = direct && { host: direct.host, port: direct.port, user: direct.username };
      return pod.status === 'RUNNING' && isConnection(connection)
        ? { state: 'running', connection }
        : { state: 'starting' };
    },

    async stop(id) {
      try {
        // Deleted, not paused: a paused machine still costs money for its disk.
        await call('DELETE', `/pods/${encodeURIComponent(id)}`);
      } catch (error) {
        if (/** @type {ProviderError} */ (error).status !== 404) throw error;
      }
    },
  };
}
