// Machines from Vast, through its REST API (https://docs.vast.ai/api-reference, read in December 2026).
import { GPU_MODELS, findModel } from '../../src/config/gpus.js';
import { isConnection } from '../../src/domain/connection.js';
import { DISK } from './config.js';
import { ProviderError, Refusal, createCaller, createNames, toUnits } from './provider.js';

const URL = 'https://console.vast.ai';
const MOST_PAGES = 40;
/** The cheapest one may be gone in a minute, so the price comes from a few. */
const COMPARED = 5;

/**
 * @param {{ key: string, chainId: number, fetcher?: typeof fetch }} options
 * @returns {import('./provider.js').Provider}
 */
export function createVast({ key, chainId, fetcher }) {
  const call = createCaller({ name: 'Vast', url: URL, key, fetcher });
  const names = createNames(chainId);

  /** Verified machines with one card of this model, the cheapest first. @param {string} gpuName @param {number} [minutes] @returns {Promise<any[]>} */
  const search = async (gpuName, minutes = 0) => {
    const model = findModel(gpuName);
    if (!model?.vast) return [];
    const { offers = [] } =
      (await call('POST', '/api/v0/bundles/', {
        type: 'ondemand',
        gpu_name: { in: [model.vast] },
        // Some sellers put more or less memory on the same card.
        gpu_ram: { gte: model.memory * 950, lte: model.memory * 1_100 },
        num_gpus: { eq: 1 },
        verified: { eq: true },
        rentable: { eq: true },
        reliability: { gte: 0.98 },
        direct_port_count: { gte: 1 },
        disk_space: { gte: DISK },
        duration: { gte: minutes * 60 + 86_400 },
        allocated_storage: DISK,
        order: [['dph_total', 'asc']],
        limit: COMPARED,
      })) ?? {};
    return Array.isArray(offers) ? offers : [];
  };

  const list = async () => {
    const found = [];
    let cursor = '';
    for (let page = 0; page < MOST_PAGES; page += 1) {
      const query = new URLSearchParams({ limit: '25', ...(cursor && { after_token: cursor }) });
      const answer = await call('GET', `/api/v1/instances?${query}`);
      for (const { id, label, start_date: started } of answer?.instances ?? []) {
        const jobId = names.read(label);
        const createdAt = typeof started === 'number' ? Math.round(started * 1000) : null;
        if (jobId !== null) found.push({ id: String(id), jobId, createdAt });
      }
      if (!answer?.next_token) return found;
      cursor = answer.next_token;
    }
    throw new ProviderError('Vast', 'GET /api/v1/instances');
  };

  return {
    name: 'vast',
    automatic: true,
    sells: (gpuName) => Boolean(findModel(gpuName)?.vast),
    list,

    async listOffers() {
      const all = [];
      // One after the other: Vast refuses questions that come too fast.
      for (const { name, vast } of GPU_MODELS) {
        if (!vast) continue;
        const prices = (await search(name)).map((offer) => toUnits(offer.dph_total));
        const price = prices.findLast((item) => item !== null);
        if (price) all.push({ gpuName: name, price });
      }
      return all;
    },

    async create({ jobId, gpuName, image, sshKey }, minutes) {
      let id = (await list()).find((machine) => machine.jobId === jobId)?.id;
      if (!id) {
        const [offer] = await search(gpuName, minutes);
        if (!offer) throw new Refusal(`No ${gpuName} is free at our provider right now.`);
        const made = await call('PUT', `/api/v0/asks/${Number(offer.id)}/`, {
          image,
          label: names.of(jobId),
          disk: DISK,
          runtype: 'ssh_direct',
          target_state: 'running',
          cancel_unavail: true,
        });
        if (!made?.new_contract) {
          throw new Refusal(`No ${gpuName} could be rented at our provider right now.`);
        }
        id = String(made.new_contract);
      }
      // Also for a machine from an earlier try, which may have been cut off before this.
      await call('POST', `/api/v0/instances/${id}/ssh`, { ssh_key: sshKey });
      return id;
    },

    async status(id) {
      let machine;
      try {
        machine = (await call('GET', `/api/v0/instances/${id}`))?.instances;
      } catch (error) {
        if (/** @type {ProviderError} */ (error).status === 404) return { state: 'gone' };
        throw error;
      }
      if (!machine) return { state: 'gone' };
      const { actual_status: now, public_ipaddr: host, ports, ssh_host, ssh_port } = machine;
      // Their documentation: from these it never comes back.
      if (now === 'exited') return { state: 'stopped' };
      if (now === 'unknown' || now === 'offline') return { state: 'broken' };
      const open = Number(ports?.['22/tcp']?.[0]?.HostPort);
      const connection = open
        ? { host: String(host).trim(), port: open, user: 'root' }
        : { host: ssh_host, port: ssh_port, user: 'root' };
      return now === 'running' && isConnection(connection)
        ? { state: 'running', connection }
        : { state: 'starting' };
    },

    async stop(id) {
      try {
        await call('DELETE', `/api/v0/instances/${id}`);
      } catch (error) {
        if (/** @type {ProviderError} */ (error).status !== 404) throw error;
      }
    },
  };
}
