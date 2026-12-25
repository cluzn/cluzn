// The first time a device draws one of the engines, its graphics driver has to translate the shaders,
// which can take a second. Asking whether it is done makes the whole page wait. This lets the driver
// work in the background first, so that the engine finds everything ready when it asks.

const POLL = 30;
const PATIENCE = 6000;

/** @typedef {{ sources: [number, string][], names: [number, string][] }} Recipe */

/** What an engine may ask a context about the device. The stand-in passes it on, because the text of a
 * shader depends on the answers. */
const ABOUT_DEVICE = ['getParameter', 'getShaderPrecisionFormat', 'getContextAttributes'];

const pause = (time = 0) => new Promise((resolve) => setTimeout(resolve, time));

/**
 * Lets everything that `run` starts believe that it is on screen, and keeps the frames it asks for.
 * Nothing else can run in between, so nobody else ever sees the two functions that are exchanged here.
 *
 * @template T
 * @param {FrameRequestCallback[]} frames
 * @param {() => T} run
 */
function onStage(frames, run) {
  const { IntersectionObserver: observer, requestAnimationFrame: frame } = window;
  window.requestAnimationFrame = (callback) => frames.push(callback);
  window.IntersectionObserver = /** @type {any} */ (
    class {
      /** @param {(entries: { isIntersecting: boolean }[]) => void} seen */
      constructor(seen) {
        this.observe = () => seen([{ isIntersecting: true }]);
        this.disconnect = () => {};
      }
    }
  );
  try {
    return run();
  } finally {
    window.requestAnimationFrame = frame;
    window.IntersectionObserver = observer;
  }
}

/**
 * Runs `create` against a stand-in that draws nothing and only notes which programs it wants.
 *
 * @param {(canvas: HTMLCanvasElement) => { destroy(): void } | null} create
 * @param {HTMLCanvasElement} stage
 */
async function rehearse(create, stage) {
  /** @type {Recipe[]} */
  const recipes = [];
  /** @type {any} */
  let gl = null;
  /** @type {Record<string, (...args: any[]) => unknown>} */
  const known = {
    // The stand-in may be thrown away, the real context may not.
    getExtension: (name) =>
      name === 'WEBGL_lose_context' ? { loseContext() {} } : gl?.getExtension(name),
    createShader: (type) => [type, ''],
    shaderSource: (shader, source) => {
      shader[1] = source;
    },
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    createProgram: () => {
      const recipe = { sources: [], names: [] };
      recipes.push(recipe);
      return recipe;
    },
    attachShader: (recipe, shader) => recipe.sources.push(shader),
    bindAttribLocation: (recipe, index, name) => recipe.names.push([index, name]),
    // Every program is fine and has no uniforms to look up.
    getProgramParameter: (_recipe, what) => what === WebGL2RenderingContext.LINK_STATUS && true,
    getProgramInfoLog: () => '',
    checkFramebufferStatus: () => WebGL2RenderingContext.FRAMEBUFFER_COMPLETE,
    // Things that are kept in lists have to be different from each other.
    ...Object.fromEntries(
      ['Buffer', 'Framebuffer', 'Renderbuffer', 'Texture', 'VertexArray'].map((kind) => [
        `create${kind}`,
        () => ({}),
      ]),
    ),
    ...Object.fromEntries(
      ABOUT_DEVICE.map((name) => [name, (...args) => gl?.[name]?.(...args) ?? null]),
    ),
  };
  const context = new Proxy(known, {
    get: (target, name) =>
      target[String(name)] ?? Reflect.get(WebGL2RenderingContext, name) ?? (() => null),
  });
  const canvas = document.createElement('canvas');
  Object.assign(canvas, {
    getContext: (/** @type {string} */ kind, /** @type {unknown} */ wanted) => {
      gl ??= stage.getContext(kind, wanted);
      return gl && context;
    },
  });
  /** @type {FrameRequestCallback[]} */
  const frames = [];
  const engine = onStage(frames, () => create(canvas));
  // Engines ask for most of their programs only when they draw. One frame is enough, and it gets a turn
  // of its own, so that the page can answer in between.
  await pause();
  onStage([], () => {
    for (const draw of frames) draw(performance.now());
    engine?.destroy();
  });
  return { recipes, gl: /** @type {WebGL2RenderingContext | null} */ (gl) };
}

/**
 * Prepares the canvas for an engine. Where this cannot be done it returns at once, and the engine
 * starts as it would have without.
 *
 * @param {HTMLCanvasElement} canvas the one the engine gets afterwards
 * @param {(canvas: HTMLCanvasElement) => { destroy(): void } | null} create
 */
export async function warmUp(canvas, create) {
  if (typeof WebGL2RenderingContext === 'undefined') return;
  const { recipes, gl } = await rehearse(create, canvas);
  const background = gl?.getExtension('KHR_parallel_shader_compile');
  if (!gl || !background) return;

  /** @type {WebGLProgram[]} */
  const programs = [];
  for (const { sources, names } of recipes) {
    await pause();
    const program = gl.createProgram();
    for (const [type, source] of sources) {
      const shader = /** @type {WebGLShader} */ (gl.createShader(type));
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    for (const [index, name] of names) gl.bindAttribLocation(program, index, name);
    gl.linkProgram(program);
    programs.push(program);
  }
  const limit = performance.now() + PATIENCE;
  const busy = () =>
    programs.some((program) => !gl.getProgramParameter(program, background.COMPLETION_STATUS_KHR));
  while (busy() && performance.now() < limit) {
    await pause(POLL);
  }
  for (const program of programs) gl.deleteProgram(program);
}
