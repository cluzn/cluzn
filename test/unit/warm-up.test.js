// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createProgram } from '../../src/engine/gl.js';
import { engineSlot } from '../../src/pages/home/engine-slot.js';
import { warmUp } from '../../src/pages/home/warm-up.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A graphics context that needs a few questions before its programs are done. */
function fakeGraphics(rounds = 2) {
  const context = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    getExtension: vi.fn(() => ({ COMPLETION_STATUS_KHR: 99, loseContext: vi.fn() })),
    createProgram: vi.fn(() => ({})),
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    attachShader: vi.fn(),
    deleteShader: vi.fn(),
    bindAttribLocation: vi.fn(),
    linkProgram: vi.fn(),
    deleteProgram: vi.fn(),
    getProgramParameter: vi.fn(() => (rounds -= 1) < 0),
  };
  vi.stubGlobal('WebGL2RenderingContext', { VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3 });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(/** @type {any} */ (context));
  return context;
}

/** An engine with one program, built with the helper that the real ones use. */
const engine = (/** @type {HTMLCanvasElement} */ canvas) => {
  createProgram(canvas.getContext('webgl2', { alpha: true }), 'vertex', 'fragment');
  return { destroy: vi.fn() };
};

it('compiles exactly what the engine will ask for, and waits without blocking', async () => {
  const gl = fakeGraphics();
  await warmUp(document.createElement('canvas'), engine);
  expect(gl.shaderSource.mock.calls.map((call) => call[1])).toEqual(['vertex', 'fragment']);
  expect(gl.bindAttribLocation).toHaveBeenCalledWith(expect.anything(), 0, 'aPos');
  expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledWith('webgl2', { alpha: true });
  expect(gl.getProgramParameter).toHaveBeenCalledTimes(3);
  expect(gl.deleteProgram).toHaveBeenCalledTimes(1);
});

it('does nothing where there is no WebGL', async () => {
  const create = vi.fn();
  await warmUp(document.createElement('canvas'), create);
  expect(create).not.toHaveBeenCalled();
});

it('does not start a drawing that was stopped while it was prepared', async () => {
  fakeGraphics();
  const started = vi.fn(() => ({ destroy() {} }));
  const create = (/** @type {HTMLCanvasElement} */ canvas, /** @type {boolean} */ rehearsal) =>
    rehearsal ? engine(canvas) : started();
  const fail = vi.fn();
  const host = document.createElement('div');
  const slot = engineSlot(host, create, fail, { warm: true });
  slot.start();
  slot.stop();
  slot.start();
  await vi.waitFor(() => expect(slot.engine).not.toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(started).toHaveBeenCalledTimes(1);
  expect(host.children).toHaveLength(1);
  expect(fail).not.toHaveBeenCalled();
});

it('starts the drawing even when the preparation fails', async () => {
  fakeGraphics();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const slot = engineSlot(
    document.createElement('div'),
    (_canvas, rehearsal) => {
      if (rehearsal) throw new Error('no rehearsal');
      return { destroy() {} };
    },
    undefined,
    { warm: true },
  );
  slot.start();
  await vi.waitFor(() => expect(slot.engine).not.toBeNull());
});
