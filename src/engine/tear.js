// A sheet of engraved green paper that rips open around the cursor and slowly heals.
import { QUAD_VERT, bindTexture, createProgram, createQuad, fitCanvas, runWhileVisible } from './gl.js';

const MAX_TEARS = 18;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uReveal;
uniform vec2 uSize, uPointer;
uniform vec3 uTears[${MAX_TEARS}];
uniform vec3 uHole;
uniform float uTime, uSplit, uRevealAspect, uPaper;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y) * 2.0 - 1.0;
}
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.03 + 7.1) * 0.29 + noise(p * 4.1 + 3.7) * 0.16; }
float smax(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }
float calm;
float field(vec2 p) {
  float f = -1.0;
  if (uHole.z > 0.001) {
    vec2 q = (p - uHole.xy) * vec2(1.0, 0.94);
    f = smax(f, uHole.z - length(q) + fbm(p * 3.1 + 11.0) * 0.08 * smoothstep(0.0, 0.2, uHole.z), 0.045);
  }
  if (uSplit > -5.0) f = smax(f, p.x - uSplit + p.y * 0.22 + fbm(p * 2.2 + 4.0) * 0.17, 0.045);
  for (int i = 0; i < ${MAX_TEARS}; i++) if (uTears[i].z > 0.0) f = smax(f, uTears[i].z - length(p - uTears[i].xy), 0.045);
  calm = f;
  float body = smoothstep(-0.4, -0.05, f);
  return f + body * (noise(p * 13.0) * 0.024 + noise(p * 42.0) * 0.011 + noise(p * 120.0) * 0.004);
}
// Banknote style engraving: interference of slow waves drawn as fine lines.
vec3 paper(vec2 p, float px) {
  p += uPointer * 0.006;
  float t = uTime * 0.02;
  vec3 base = mix(vec3(0.0022, 0.0150, 0.0088), vec3(0.0052, 0.0360, 0.0205), 0.5 + 0.5 * fbm(p * 0.9 + t));
  float a = p.y * 46.0 + sin(p.x * 5.0 + t * 3.0) * 5.0 + sin(p.x * 2.1 - t * 2.0) * 7.0;
  float b = p.y * 46.0 + sin(p.x * 5.0 + 2.3 + t * 2.0) * 5.0 + sin(p.x * 2.1 + 1.4 + t) * 7.0;
  float w = 0.13 + px * 24.0;
  float la = smoothstep(w, 0.0, abs(fract(a) - 0.5)), lb = smoothstep(w, 0.0, abs(fract(b) - 0.5));
  float r = length(p - vec2(0.0, -0.02)), ang = atan(p.y + 0.02, p.x);
  float rose = r * 60.0 + sin(ang * 12.0) * 2.4 * smoothstep(0.1, 0.5, r);
  float lr = smoothstep(w, 0.0, abs(fract(rose) - 0.5)) * smoothstep(0.62, 0.30, r);
  float fade = smoothstep(0.0, 0.5, fbm(p * 1.3 + 9.0) + 0.45);
  base += vec3(0.010, 0.070, 0.038) * (la + lb) * 0.62 * fade;
  base += vec3(0.40, 0.26, 0.05) * lr * 0.30;
  return base * (0.985 + 0.03 * hash(p * 900.0));
}
vec2 cover(vec2 p, float zoom) {
  float aspect = uSize.x / uSize.y;
  vec2 s = aspect > uRevealAspect ? vec2(1.0, uRevealAspect / aspect) : vec2(aspect / uRevealAspect, 1.0);
  return vec2(p.x / aspect, p.y) * s / zoom + 0.5;
}
void main() {
  float aspect = uSize.x / uSize.y, px = 1.0 / uSize.y;
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
  float f = field(p);
  float core = 0.012 + 0.008 * noise(p * 26.0);
  vec3 under = pow(texture(uReveal, cover(p - uPointer * 0.016, 1.1)).rgb, vec3(2.2)) * mix(0.30, 1.0, smoothstep(-0.01, 0.085, calm));
  vec3 sheet = paper(p, px);
  float lip = smoothstep(-core - 0.055, -core, f);
  sheet *= 1.0 - 0.30 * lip;
  sheet += vec3(0.05, 0.08, 0.05) * smoothstep(-core - 0.006, -core - 0.002, f) * 0.5;
  float fibre = 0.93 + 0.07 * noise(p * vec2(210.0, 170.0));
  vec3 edge = vec3(0.90, 0.86, 0.74) * fibre * mix(1.0, 0.72, smoothstep(-core * 0.5, 0.0, f));
  float aa = px * 1.4;
  vec3 c = mix(sheet, edge, smoothstep(-core - aa, -core + aa, f) * uPaper);
  c = mix(c, under, smoothstep(-aa, aa, f));
  c += (hash(vUv * uSize + fract(uTime) * 61.0) - 0.5) * 0.010;
  outColor = vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)), 1.0);
}`;

const easeOut = (t) => 1 - (1 - t) ** 4;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ image: string, mode?: 'hole' | 'split', life?: number, onReady?: () => void }} options
 *   hole: opens a ragged hole in the middle. split: tears the right side away along a slanted line.
 * @returns {{ destroy(): void, setOpen(value: number): void } | null}
 *   setOpen(0..1) lets page scroll drive the opening.
 */
export function createTear(canvas, { image, mode = 'hole', life = 2.8, onReady } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) return null;
  const quad = createQuad(gl);
  const { program, u } = createProgram(gl, QUAD_VERT, FRAG);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([4, 20, 12, 255]));

  let ready = false;
  let revealAspect = 16 / 9;
  let readyAt = null;
  let driven = null;
  const picture = new Image();
  picture.decoding = 'async';
  picture.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    revealAspect = picture.naturalWidth / picture.naturalHeight;
    ready = true;
    onReady?.();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) still();
  };
  picture.src = image;

  const tears = [];
  const live = { x: 0, y: 0, on: 0, over: false, sx: 0, sy: 0 };
  let clock = 0;
  let lastDrop = null;
  const toUnits = (event) => {
    const box = canvas.getBoundingClientRect();
    return [((event.clientX - box.left) / box.width - 0.5) * (box.width / box.height), 0.5 - (event.clientY - box.top) / box.height];
  };
  const drop = (x, y, radius, seconds) => {
    tears.push({ x, y, radius, seconds, born: clock });
    if (tears.length > MAX_TEARS - 1) tears.shift();
  };
  const onMove = (event) => {
    const [x, y] = toUnits(event);
    Object.assign(live, { x, y, over: true });
    if (!lastDrop || Math.hypot(x - lastDrop[0], y - lastDrop[1]) > 0.055) {
      drop(x, y, 0.082 + Math.random() * 0.03, life);
      lastDrop = [x, y];
    }
  };
  const onDown = (event) => { const [x, y] = toUnits(event); drop(x, y, 0.17, life * 1.5); };
  const onLeave = () => { live.over = false; lastDrop = null; };
  canvas.addEventListener('pointermove', onMove, { passive: true });
  canvas.addEventListener('pointerdown', onDown, { passive: true });
  canvas.addEventListener('pointerleave', onLeave);

  const paint = (time, open) => {
    fitCanvas(canvas, 1.5);
    const aspect = canvas.width / canvas.height;
    const packed = new Float32Array(MAX_TEARS * 3);
    let n = 0;
    for (let i = tears.length - 1; i >= 0; i -= 1) {
      const tear = tears[i];
      const age = (time - tear.born) / tear.seconds;
      if (age >= 1) tears.splice(i, 1);
      else {
        const shrink = clamp((age - 0.07) / 0.93, 0, 1);
        const size = tear.radius * Math.min(age / 0.07, 1) * (1 - shrink * shrink * (3 - 2 * shrink));
        packed.set([tear.x, tear.y, size], n * 3);
        n += 1;
      }
    }
    packed.set([live.x, live.y, 0.075 * live.on], (MAX_TEARS - 1) * 3);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    bindTexture(gl, 0, texture, u.uReveal);
    gl.uniform2f(u.uSize, canvas.width, canvas.height);
    gl.uniform2f(u.uPointer, live.sx, live.sy);
    gl.uniform3fv(u.uTears, packed);
    gl.uniform3f(u.uHole, 0, -0.02, mode === 'hole' ? 0.34 * open : 0);
    gl.uniform1f(u.uSplit, mode === 'split' ? aspect * (0.75 - 0.63 * open) : -10);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uRevealAspect, revealAspect);
    gl.uniform1f(u.uPaper, 1);
    quad();
  };
  const openness = (time) => {
    if (driven !== null) return driven;
    if (!ready) return 0;
    readyAt ??= time;
    const t = clamp((time - readyAt - 0.35) / 1.5, 0, 1);
    return easeOut(t) + Math.sin(t * Math.PI) * 0.06;
  };
  function still() {
    live.on = 0;
    paint(0, driven ?? 1);
  }
  const stop = runWhileVisible(canvas, (time, delta) => {
    clock = time;
    live.on += ((live.over ? 1 : 0) - live.on) * Math.min(delta * 9, 1);
    live.sx += (live.x - live.sx) * Math.min(delta * 3, 1);
    live.sy += (live.y - live.sy) * Math.min(delta * 3, 1);
    paint(time, openness(time));
  }, { still });

  return {
    setOpen(value) { driven = clamp(value, 0, 1.4); },
    destroy() {
      stop();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerleave', onLeave);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
