// The seven functions. The site, the assistant and the MCP server all run exactly these.
import { PlainError, explain } from '../../src/wallet/errors.js';
import { HttpError } from '../errors.js';
import { agentRecord } from './agent-record.js';
import { findAgent } from './find-agent.js';
import { gpuPrices, gpuQuote } from './gpu.js';
import { prepareTransaction } from './prepare-transaction.js';
import { protocolStatus } from './protocol-status.js';
import { quoteLine } from './quote-line.js';
import { ToolError } from './shared.js';

/** @typedef {import('./shared.js').Tool} Tool */
/** @typedef {{ ok: false, code: string, message: string }} Failure */

export const TOOLS = [
  protocolStatus,
  findAgent,
  agentRecord,
  quoteLine,
  gpuPrices,
  gpuQuote,
  prepareTransaction,
];
const BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));
/** @param {string} name */
export const findTool = (name) => BY_NAME.get(name) ?? null;

export const MOST_BYTES = 6 * 1024;
const TIMEOUT = 20_000;

/** @param {string} code @param {string} message @returns {Failure} */
const failure = (code, message) => ({ ok: false, code, message });

/** What is wrong with an input, in one line. @param {import('zod').ZodError} error */
const problems = ({ issues }) =>
  issues
    .slice(0, 3)
    .map(({ path, message }) => (path.length > 0 ? `${path.join('.')}: ${message}` : message))
    .join('. ')
    .slice(0, 400);

/** @param {unknown} error @param {string} name @returns {Failure} */
function toFailure(error, name) {
  if (error instanceof ToolError || error instanceof HttpError) {
    return failure(error.code, error.message);
  }
  if (error instanceof PlainError) return failure('not_possible', error.message);
  const { kind, text } = explain(error);
  // Only the name: the message of an RPC error can contain the address with our key.
  console.warn(`${name} did not work: ${/** @type {Error} */ (error)?.name}`);
  if (kind === 'failed' && text.startsWith('The network')) {
    return failure('chain_unavailable', 'The chain did not answer. Try again soon.');
  }
  return /** @type {any} */ (error)?.name === 'ContractFunctionExecutionError'
    ? failure('refused', text)
    : failure('failed', 'This function did not work right now. Try again soon.');
}

/**
 * Never throws: what goes wrong is a result as well.
 *
 * @param {Tool} tool
 * @param {unknown} input
 * @param {import('./shared.js').Context} context
 * @returns {Promise<any>}
 */
export async function runTool(tool, input, context) {
  const parsed = tool.inputSchema.safeParse(input ?? {});
  if (!parsed.success) return failure('invalid_input', problems(parsed.error));
  if (!context.deployed) {
    return failure('not_deployed', 'The contracts are not deployed on this network yet.');
  }
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  try {
    const late = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new ToolError('timeout', 'This took too long. Try again soon.')),
        TIMEOUT,
      );
    });
    const result = { ok: true, ...(await Promise.race([tool.run(parsed.data, context), late])) };
    if (Buffer.byteLength(JSON.stringify(result)) > MOST_BYTES) {
      return failure('too_large', 'This result is too large. Ask for less.');
    }
    return result;
  } catch (error) {
    return toFailure(error, tool.name);
  } finally {
    clearTimeout(timer);
  }
}
