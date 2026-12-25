// The GPU models we know. The contract only knows a name and a price, so what belongs to a name stands
// here. Names and memory are the ones of the providers, read from their lists in December 2026.

/**
 * @typedef {object} GpuModel
 * @property {string} name exactly as in CluznCompute.addGpu, at most 32 letters
 * @property {number} memory in GB
 * @property {string} [runpod] the id of the type at Runpod
 * @property {string} [vast] the name at Vast
 */

/** @type {readonly GpuModel[]} */
export const GPU_MODELS = Object.freeze([
  { name: 'RTX 3090', memory: 24, runpod: 'NVIDIA GeForce RTX 3090', vast: 'RTX 3090' },
  { name: 'RTX 4090', memory: 24, runpod: 'NVIDIA GeForce RTX 4090', vast: 'RTX 4090' },
  { name: 'RTX 5090', memory: 32, runpod: 'NVIDIA GeForce RTX 5090', vast: 'RTX 5090' },
  { name: 'RTX A5000', memory: 24, runpod: 'NVIDIA RTX A5000', vast: 'RTX A5000' },
  { name: 'L4', memory: 24, runpod: 'NVIDIA L4' },
  { name: 'L40S', memory: 48, runpod: 'NVIDIA L40S' },
  { name: 'A100 PCIe', memory: 80, runpod: 'NVIDIA A100 80GB PCIe', vast: 'A100 PCIE' },
  { name: 'A100 SXM', memory: 80, runpod: 'NVIDIA A100-SXM4-80GB', vast: 'A100 SXM4' },
  { name: 'H100 PCIe', memory: 80, runpod: 'NVIDIA H100 PCIe' },
  { name: 'H100 SXM', memory: 80, runpod: 'NVIDIA H100 80GB HBM3' },
  { name: 'H200 SXM', memory: 141, runpod: 'NVIDIA H200', vast: 'H200' },
]);

/** @param {string} name */
export const findModel = (name) => GPU_MODELS.find((model) => model.name === name) ?? null;
