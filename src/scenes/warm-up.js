// The first time a device draws one of the engines, its graphics driver has to translate the shaders,
// which can take a second. Asking whether it is done makes the whole page wait. This lets the driver
// work in the background first, so that the engine finds everything ready when it asks.

const POLL = 30;
const PATIENCE = 6000;

/** @typedef {{ sources: [number, string][], names: [number, string][] }} Recipe */

/**
 * Runs `create` against a stand-in that draws nothing and only notes which programs it wants.
 *
 * @param {(canvas: HTMLCanvasElement) => { destroy(): void } | null} create
 */
function rehearse(create) {
  /** @type {Recipe[]} */
  const recipes = [];
  /** @type {unknown} */
  let attributes;
  /** @type {Record<string, (...args: any[]) => unknown>} */
  const known = {
    getExtension: () => ({ loseContext() {} }),
    createShader: (type) => [type, ''],
    shaderSource: (shader, source) => {
      shader[1] = source;
    },
    getShaderParameter: () => true,
    createProgram: () => {
      const recipe = { sources: [], names: [] };
      recipes.push(recipe);
      return recipe;
    },
    attachShader: (recipe, shader) => recipe.sources.push(shader),
    bindAttribLocation: (recipe, index, name) => recipe.names.push([index, name]),
    // Every program is fine and has no uniforms to look up.
    getProgramParameter: (_recipe, what) => what === WebGL2RenderingContext.LINK_STATUS && true,
  };
  const context = new Proxy(known, {
    get: (target, name) =>
      target[String(name)] ?? Reflect.get(WebGL2RenderingContext, name) ?? (() => null),
  });
  const canvas = document.createElement('canvas');
  Object.assign(canvas, {
    getContext: (/** @type {string} */ _kind, /** @type {unknown} */ wanted) => {
      attributes = wanted;
      return context;
    },
  });
  create(canvas)?.destroy();
  return { recipes, attributes };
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
  const { recipes, attributes } = rehearse(create);
  const gl = /** @type {WebGL2RenderingContext | null} */ (canvas.getContext('webgl2', attributes));
  const background = gl?.getExtension('KHR_parallel_shader_compile');
  if (!gl || !background) return;

  const programs = recipes.map(({ sources, names }) => {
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
    return program;
  });
  const limit = performance.now() + PATIENCE;
  const busy = () =>
    programs.some((program) => !gl.getProgramParameter(program, background.COMPLETION_STATUS_KHR));
  while (busy() && performance.now() < limit) {
    await new Promise((resolve) => setTimeout(resolve, POLL));
  }
  for (const program of programs) gl.deleteProgram(program);
}
