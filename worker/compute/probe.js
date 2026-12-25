// Whether a machine really answers. An SSH server says its version first, before anybody signs in.
import { connect } from 'node:net';

const PATIENCE = 6_000;

/** @param {{ host: string, port: number }} connection @returns {Promise<boolean>} never throws */
export const answers = ({ host, port }) =>
  new Promise((resolve) => {
    const socket = connect({ host, port });
    /** @param {boolean} result */
    const end = (result) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => end(false), PATIENCE);
    socket.once('data', (data) => end(data.subarray(0, 4).toString('latin1') === 'SSH-'));
    // Nobody there, or a name that does not exist. Both are a no.
    socket.once('error', () => end(false));
    socket.once('close', () => end(false));
  });
