// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createProgram } from '../../src/engine/gl.js';
import { warmUp } from '../../src/scenes/warm-up.js';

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
