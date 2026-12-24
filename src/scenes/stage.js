// Shared 3D stage for the Cluzn scenes: renderer, studio light, soft glow, pointer, sizing and lifetime.
// The canvas stays transparent, so each scene sits on whatever the page paints behind it.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { runWhileVisible } from '../engine/gl.js';

export const COLOUR = {
  ink: 0x07140d,
  green900: 0x06251a,
  green700: 0x0b6e37,
  green500: 0x12a150,
  green300: 0x5fe39b,
  mint: 0xbdf7d3,
  gold700: 0xc98a14,
  gold500: 0xf0be3c,
  gold300: 0xf6d068,
};

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const shader = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
  vertexShader: VERT, fragmentShader: `varying vec2 vUv;\n${fragmentShader}`, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
});

/** Light that adds itself to the picture without making the canvas opaque. */
export const GLOW = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

/** A dark studio with gold and green light panels, baked once into a reflection map. */
function studio(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030806);
  const panel = (colour, power, size, at) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power), side: THREE.DoubleSide }));
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
  };
  panel(0xfff1cf, 9, [7, 3], [-3, 6, 4]);
  panel(0xd9ffe9, 4, [2, 8], [-8, 1, 2]);
  panel(0xffd98a, 5, [2, 7], [8, 2, 3]);
  panel(0x2fd27f, 2.2, [9, 3], [0, -6, 3]);
  panel(0x9fffcb, 3, [8, 2], [0, 3, -8]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const map = pmrem.fromScene(scene, 0.03).texture;
  pmrem.dispose();
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return map;
}

/** Downsample, blur and add back: a wide soft glow for a few milliseconds on a phone. */
function createGlow() {
  const LEVELS = 5;
  let targets = [];
  const down = shader(`uniform sampler2D uMap; uniform vec2 uPx; uniform float uCut;
    void main() {
      vec4 c = texture2D(uMap, vUv) * 4.0;
      c += texture2D(uMap, vUv + uPx) + texture2D(uMap, vUv - uPx) + texture2D(uMap, vUv + vec2(uPx.x, -uPx.y)) + texture2D(uMap, vUv + vec2(-uPx.x, uPx.y));
      c /= 8.0;
      float m = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(min(c.rgb, vec3(12.0)) * (uCut > 0.0 ? smoothstep(uCut, uCut * 2.6, m) : 1.0), 1.0);
    }`, { uMap: { value: null }, uPx: { value: new THREE.Vector2() }, uCut: { value: 0 } });
  const up = shader(`uniform sampler2D uMap, uBase; uniform vec2 uPx;
    void main() {
      vec3 c = vec3(0.0);
      c += texture2D(uMap, vUv + uPx * vec2(-2.0, 0.0)).rgb + texture2D(uMap, vUv + uPx * vec2(2.0, 0.0)).rgb;
      c += texture2D(uMap, vUv + uPx * vec2(0.0, 2.0)).rgb + texture2D(uMap, vUv + uPx * vec2(0.0, -2.0)).rgb;
      c += 2.0 * (texture2D(uMap, vUv + uPx).rgb + texture2D(uMap, vUv - uPx).rgb + texture2D(uMap, vUv + uPx * vec2(1.0, -1.0)).rgb + texture2D(uMap, vUv + uPx * vec2(-1.0, 1.0)).rgb);
      gl_FragColor = vec4(texture2D(uBase, vUv).rgb + c / 12.0, 1.0);
    }`, { uMap: { value: null }, uBase: { value: null }, uPx: { value: new THREE.Vector2() } });
  const quad = new FullScreenQuad(down);
  const make = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
  return {
    resize(width, height) {
      for (const t of targets) { t.down.dispose(); t.up.dispose(); }
      targets = Array.from({ length: LEVELS }, (_, i) => {
        const w = Math.max(2, width >> (i + 1));
        const h = Math.max(2, height >> (i + 1));
        return { down: make(w, h), up: make(w, h) };
      });
    },
    render(renderer, source, cut) {
      quad.material = down;
      let from = source;
      targets.forEach((t, i) => {
        down.uniforms.uMap.value = from.texture;
        down.uniforms.uPx.value.set(1 / from.width, 1 / from.height);
        down.uniforms.uCut.value = i === 0 ? cut : 0;
        renderer.setRenderTarget(t.down);
        quad.render(renderer);
        from = t.down;
      });
      quad.material = up;
      for (let i = LEVELS - 2; i >= 0; i -= 1) {
        up.uniforms.uMap.value = from.texture;
        up.uniforms.uBase.value = targets[i].down.texture;
        up.uniforms.uPx.value.set(1 / from.width, 1 / from.height);
        renderer.setRenderTarget(targets[i].up);
        quad.render(renderer);
        from = targets[i].up;
      }
      return from.texture;
    },
    dispose() {
      for (const t of targets) { t.down.dispose(); t.up.dispose(); }
      down.dispose();
      up.dispose();
      quad.dispose();
    },
  };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} options
 * @param {number} [options.fov]
 * @param {number} [options.glow] strength of the soft light
 * @param {[number, number]} [options.center] where the scene sits in the canvas, -1..1
 * @param {(stage: object) => { update(time: number, delta: number): void, layout?(aspect: number): void, settle?(): void }} options.build
 * @returns {object | null} null when WebGL2 is missing
 */
export function createStage(canvas, { fov = 30, glow = 0.5, cut = 0.8, center = [0, 0], build }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const environment = studio(renderer);
  scene.environment = environment;
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 120);
  const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
  const light = createGlow();
  const finish = shader(`uniform sampler2D uMap, uGlow; uniform float uStrength;
    vec3 film(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    void main() {
      vec4 base = texture2D(uMap, vUv);
      vec3 c = film((base.rgb + texture2D(uGlow, vUv).rgb * uStrength) * 0.92);
      c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      float a = clamp(max(base.a, max(c.r, max(c.g, c.b))), 0.0, 1.0);
      gl_FragColor = vec4(min(c + n / 255.0 * a, vec3(a)), a);
    }`, { uMap: { value: target.texture }, uGlow: { value: null }, uStrength: { value: glow } });
  const quad = new FullScreenQuad(finish);

  const pointer = { x: 0, y: 0, sx: 0, sy: 0, inside: false, force: 0 };
  const stage = { THREE, renderer, scene, camera, canvas, pointer, aspect: 1, narrow: false, progress: 0, center: [...center], still: false, dead: false, refresh() {} };
  const content = build(stage);

  let ratioCap = window.innerWidth < 760 ? 1.5 : 1.75;
  let size = '';
  const fit = () => {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, ratioCap);
    const key = `${width}x${height}@${ratio}/${stage.center}`;
    if (key === size) return;
    size = key;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    target.setSize(w, h);
    light.resize(w, h);
    stage.aspect = width / height;
    stage.narrow = stage.aspect < 0.9;
    camera.aspect = stage.aspect;
    camera.setViewOffset(w, h, (-stage.center[0] * w) / 2, (stage.center[1] * h) / 2, w, h);
    camera.updateProjectionMatrix();
    content.layout?.(stage.aspect);
  };
  const paint = () => {
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    finish.uniforms.uGlow.value = light.render(renderer, target, cut);
    renderer.setRenderTarget(null);
    quad.render(renderer);
  };

  const onMove = (event) => {
    const box = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - box.left) / box.width) * 2 - 1;
    pointer.y = 1 - ((event.clientY - box.top) / box.height) * 2;
    pointer.inside = Math.abs(pointer.x) <= 1 && Math.abs(pointer.y) <= 1;
  };
  const onLeave = () => { pointer.inside = false; };
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);

  const still = () => {
    stage.still = true;
    fit();
    content.settle?.();
    paint();
  };
  // For content that arrives late: with reduced motion there is no next frame, so draw again.
  stage.refresh = () => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) still(); };

  let slow = 0;
  let frames = 0;
  const stop = runWhileVisible(canvas, (time, delta) => {
    stage.still = false;
    fit();
    const k = Math.min(delta * 4, 1);
    pointer.sx += (pointer.x - pointer.sx) * k;
    pointer.sy += (pointer.y - pointer.sy) * k;
    pointer.force += ((pointer.inside ? 1 : 0) - pointer.force) * k;
    content.update(time, delta);
    paint();
    // Weak graphics chip: lower the resolution step by step instead of dropping frames.
    frames += 1;
    slow = delta > 1 / 42 ? slow + 1 : Math.max(0, slow - 0.5);
    if (frames > 40 && slow > 45 && ratioCap > 0.8) {
      ratioCap = Math.max(0.8, ratioCap - 0.3);
      slow = 0;
    }
  }, { still });

  return {
    stage,
    content,
    /** Page scroll through the section, 0 when it enters and 1 when it leaves. */
    setProgress(value) { stage.progress = Math.min(Math.max(value, 0), 1); },
    setCenter(x, y) { stage.center = [x, y]; },
    destroy() {
      stage.dead = true;
      stop();
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat()) {
          m?.map?.dispose();
          m?.dispose();
        }
      });
      environment.dispose();
      target.dispose();
      light.dispose();
      finish.dispose();
      quad.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

/** Repeatable random numbers, so a scene looks the same on every visit. */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
