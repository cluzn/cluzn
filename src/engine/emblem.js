// The Cluzn emblem as a cloud of GPU particles, stirred by the cursor through a small fluid simulation.
// The shape is the real logo: three folded blades in a hexagonal pinwheel around a cut gem.
import {
  QUAD_VERT, bindTexture, createPingPong, createProgram, createQuad, createTarget, fitCanvas, runWhileVisible,
} from './gl.js';

const FLUID_SIZE = 160;
const PRESSURE_STEPS = 8;

/** The six corners of one blade, taken from the logo geometry. The other two are 120 degree turns. */
function bladeCorners() {
  const radius = 0.93;
  const half = 0.2;
  const gap = 0.06;
  const arm = 0.4;
  const normals = [-0.5, 0.5, 1.5, 2.5].map((k) => {
    const a = Math.PI / 2 + (k * Math.PI) / 3;
    return [Math.cos(a), Math.sin(a)];
  });
  const apothem = radius * Math.cos(Math.PI / 6);
  const cross = ([ax, ay], c1, [bx, by], c2) => {
    const d = ax * by - ay * bx;
    return [(c1 * by - c2 * ay) / d, (ax * c2 - bx * c1) / d];
  };
  const [prev, a, b, next] = normals;
  const start = [-prev[0], -prev[1]];
  const startAt = -(apothem - half - gap);
  const endAt = apothem + arm;
  return [
    cross(a, apothem + half, start, startAt),
    cross(a, apothem + half, b, apothem + half),
    cross(b, apothem + half, next, endAt),
    cross(b, apothem - half, next, endAt),
    cross(b, apothem - half, a, apothem - half),
    cross(a, apothem - half, start, startAt),
  ];
}

/** Distance to the edge of one blade, positive inside. */
function depthInside(corners, x, y) {
  let nearest = Infinity;
  let inside = false;
  for (let i = 0, j = 5; i < 6; j = i, i += 1) {
    const [ax, ay] = corners[i];
    const [bx, by] = corners[j];
    const [ex, ey, wx, wy] = [bx - ax, by - ay, x - ax, y - ay];
    const t = Math.min(Math.max((wx * ex + wy * ey) / (ex * ex + ey * ey), 0), 1);
    nearest = Math.min(nearest, Math.hypot(wx - ex * t, wy - ey * t));
    if ((ay > y) !== (by > y) && x < (ex * (y - ay)) / ey + ax) inside = !inside;
  }
  return inside ? nearest : -nearest;
}

/** A random point spread evenly over the emblem's surface: [x, y, z, kind]. */
function homePoint(corners) {
  if (Math.random() < 0.24) {
    for (;;) {
      const x = Math.random() - 0.5;
      const y = Math.random() * 1.04 - 0.52;
      const hex = Math.max(Math.abs(x), Math.abs(x) * 0.5 + Math.abs(y) * 0.8660254);
      if (hex < 0.44) {
        const top = Math.random() < 0.72;
        const z = top ? Math.min((0.37 - hex * 0.7) / 0.72, 0.215) : -(0.37 - hex * 0.7) / 0.64;
        return [x, y, z, 1];
      }
    }
  }
  const turn = (Math.floor(Math.random() * 3) * Math.PI * 2) / 3;
  for (;;) {
    const x = Math.random() * 2.8 - 1.4;
    const y = Math.random() * 2.8 - 1.4;
    const depth = depthInside(corners, x, y);
    if (depth > 0) {
      const side = Math.random();
      const z = (0.085 + 0.62 * depth) * (side < 0.78 ? 1 : -1);
      return [Math.cos(turn) * x - Math.sin(turn) * y, Math.sin(turn) * x + Math.cos(turn) * y, z, 0];
    }
  }
}

const SDF = `
uniform vec2 uBlade[6];
float blade(vec2 p) {
  float d = 1e9, s = 1.0;
  for (int i = 0, j = 5; i < 6; j = i, i++) {
    vec2 e = uBlade[j] - uBlade[i], w = p - uBlade[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= uBlade[i].y, p.y < uBlade[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}
vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
float blades(vec3 p) {
  float d = min(blade(p.xy), min(blade(turn(p.xy, 2.0943951)), blade(turn(p.xy, -2.0943951))));
  return max(d, (abs(p.z) - 0.085 + 0.62 * d) / 1.1766);
}
float gem(vec3 p) {
  vec2 q = abs(p.xy);
  float hex = max(q.x, q.x * 0.5 + q.y * 0.8660254);
  float slope = p.z > 0.0 ? 0.72 : 0.64;
  return max(hex - 0.44, max((hex * 0.70 + abs(p.z) * slope) - 0.37, p.z - 0.215));
}
float shape(vec3 p, float kind) { return kind > 0.5 ? gem(p) : blades(p); }
vec3 shapeNormal(vec3 p, float kind) {
  const vec2 e = vec2(0.0015, -0.0015);
  return normalize(e.xyy * shape(p + e.xyy, kind) + e.yyx * shape(p + e.yyx, kind)
    + e.yxy * shape(p + e.yxy, kind) + e.xxx * shape(p + e.xxx, kind) + 1e-6);
}`;

const SIM = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outPos;
uniform sampler2D uPos, uOrigin, uFlow;
uniform mat4 uView;
uniform mat3 uUnrotate;
uniform float uTime, uStep;
${SDF}
vec3 curl(vec3 p) {
  vec3 a = p.yzx * 1.7 + uTime * 0.23, b = p.zxy * 2.9 - uTime * 0.17;
  return normalize(vec3(sin(a.x + cos(b.z)) - cos(b.y), sin(a.y + cos(b.x)) - cos(b.z), sin(a.z + cos(b.y)) - cos(b.x)) + 1e-4);
}
void main() {
  vec4 state = texture(uPos, vUv);
  vec4 origin = texture(uOrigin, vUv);
  vec3 p = state.xyz;
  float kind = origin.w;
  float d = shape(p, kind);
  vec3 n = shapeNormal(p, kind);
  p -= n * d * min(0.14 * uStep, 0.9);
  p += curl(p * 1.6) * 0.0016 * uStep;
  p += (origin.xyz - p) * 0.030 * uStep;
  vec4 clip = uView * vec4(p, 1.0);
  vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
  if (uv == clamp(uv, 0.0, 1.0)) {
    vec3 flow = texture(uFlow, uv).xyz;
    vec3 push = uUnrotate * vec3(flow.xy, length(flow.xy) * (fract(origin.x * 91.7) - 0.5));
    p += push * 0.00052 * uStep * smoothstep(0.0, 0.35, flow.z);
  }
  outPos = vec4(p, mix(state.w, clamp(abs(d) * 6.0, 0.0, 1.0), 0.2));
}`;

const DRAW_VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uPos, uOrigin;
uniform mat4 uView;
uniform mat3 uRotate;
uniform float uTime, uSize, uSide;
out vec4 vColor;
${SDF}
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  int side = int(uSide);
  ivec2 at = ivec2(gl_VertexID % side, gl_VertexID / side);
  vec4 state = texelFetch(uPos, at, 0);
  float kind = texelFetch(uOrigin, at, 0).w;
  float id = float(gl_VertexID);
  float r1 = hash(id), r2 = hash(id + 7.7), r3 = hash(id + 31.3);
  vec3 p = state.xyz * mix(1.0, 1.35, pow(r1, 160.0));
  gl_Position = uView * vec4(p, 1.0);
  vec3 n = uRotate * shapeNormal(state.xyz, kind);
  float key = max(dot(n, normalize(vec3(-0.45, 0.75, 0.55))), 0.0);
  float rim = pow(1.0 - abs(n.z), 2.0);
  float sparkle = pow(r3, 14.0) * (0.55 + 0.45 * sin(uTime * 2.6 + r2 * 40.0));
  vec3 gold = mix(vec3(0.36, 0.20, 0.03), vec3(1.0, 0.76, 0.27), key) + vec3(1.0, 0.9, 0.6) * pow(key, 6.0) * 0.7;
  vec3 green = mix(vec3(0.01, 0.17, 0.08), vec3(0.10, 0.80, 0.40), key) + vec3(0.6, 1.0, 0.78) * pow(key, 5.0) * 0.6;
  vec3 c = mix(gold, green, step(0.5, kind)) * (0.55 + 0.45 * r2) + rim * mix(vec3(0.30, 0.17, 0.03), vec3(0.02, 0.22, 0.11), step(0.5, kind));
  float fresh = 1.0 - 0.75 * state.w;
  vColor = vec4(c * fresh + sparkle * vec3(1.0, 0.93, 0.72), mix(0.62, 0.22, state.w));
  gl_PointSize = uSize * mix(0.75, 1.35, r2) * (1.0 + sparkle * 1.6) / gl_Position.w;
}`;

const DRAW_FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.28, d) * vColor.a;
  if (a < 0.01) discard;
  outColor = vec4(vColor.rgb * a, a);
}`;

const FLUID = {
  splat: `uniform sampler2D uA; uniform vec4 uLine; uniform vec3 uForce; uniform float uRadius, uAspect;
    void main() { vec2 a = uLine.xy, b = uLine.zw, p = vUv; p.x *= uAspect; a.x *= uAspect; b.x *= uAspect;
      vec2 e = b - a; float t = clamp(dot(p - a, e) / max(dot(e, e), 1e-6), 0.0, 1.0); vec2 q = p - a - e * t;
      o = texture(uA, vUv) + vec4(uForce, 0.0) * exp(-dot(q, q) / uRadius); }`,
  advect: `uniform sampler2D uA; uniform float uDelta;
    void main() { vec4 c = texture(uA, vUv); vec2 at = vUv - uDelta * c.xy * uPx;
      vec4 n = texture(uA, at); o = vec4(n.xy * exp(-uDelta * 1.1), n.z * exp(-uDelta * 1.6), 1.0); }`,
  divergence: `uniform sampler2D uA;
    void main() { float l = texture(uA, vUv - vec2(uPx.x, 0)).x, r = texture(uA, vUv + vec2(uPx.x, 0)).x;
      float b = texture(uA, vUv - vec2(0, uPx.y)).y, t = texture(uA, vUv + vec2(0, uPx.y)).y; o = vec4(0.5 * (r - l + t - b)); }`,
  pressure: `uniform sampler2D uA, uB;
    void main() { float l = texture(uA, vUv - vec2(uPx.x, 0)).x, r = texture(uA, vUv + vec2(uPx.x, 0)).x;
      float b = texture(uA, vUv - vec2(0, uPx.y)).x, t = texture(uA, vUv + vec2(0, uPx.y)).x; o = vec4((l + r + b + t - texture(uB, vUv).x) * 0.25); }`,
  project: `uniform sampler2D uA, uB;
    void main() { float l = texture(uA, vUv - vec2(uPx.x, 0)).x, r = texture(uA, vUv + vec2(uPx.x, 0)).x;
      float b = texture(uA, vUv - vec2(0, uPx.y)).x, t = texture(uA, vUv + vec2(0, uPx.y)).x; vec4 v = texture(uB, vUv); o = vec4(v.xy - 0.5 * vec2(r - l, t - b), v.z, 1.0); }`,
};

const mul = (a, b) => {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      for (let k = 0; k < 4; k += 1) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    }
  }
  return out;
};

/**
 * @param {HTMLCanvasElement} canvas transparent canvas, place it over any background
 * @param {{ particles?: number, center?: [number, number], scale?: number }} options
 *   particles: side of the position texture (320 = 102,400 points). center: -1..1 screen offset.
 * @returns {{ destroy(): void, burst(): void, setCenter(x: number, y: number, scale?: number): void } | null}
 *   null when WebGL2 float targets are missing; show the emblem.webp image instead.
 */
export function createEmblem(canvas, { particles = 320, center = [0, 0], scale = 1 } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
  gl.getExtension('OES_texture_float_linear');

  const quad = createQuad(gl);
  const sim = createProgram(gl, QUAD_VERT, SIM);
  const draw = createProgram(gl, DRAW_VERT, DRAW_FRAG);
  const fluid = Object.fromEntries(Object.entries(FLUID).map(([name, body]) => [name, createProgram(gl, QUAD_VERT,
    `#version 300 es\nprecision highp float;\nin vec2 vUv;\nout vec4 o;\nuniform vec2 uPx;\n${body}`)]));

  const blade = bladeCorners();
  const corners = new Float32Array(blade.flat());
  const total = particles * particles;
  const origin = new Float32Array(total * 4);
  const seedPos = new Float32Array(total * 4);
  for (let i = 0; i < total; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    origin.set(homePoint(blade), i * 4);
    const far = 1.4 + Math.random() * 1.8;
    seedPos.set([Math.cos(angle) * far, Math.sin(angle) * far, (Math.random() - 0.5) * 2.4, 1], i * 4);
  }
  const exact = { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, filter: gl.NEAREST };
  const smooth = { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, filter: gl.LINEAR };
  const position = createPingPong(gl, particles, particles, exact, seedPos);
  const originTarget = createTarget(gl, particles, particles, exact, origin);
  const velocity = createPingPong(gl, FLUID_SIZE, FLUID_SIZE, smooth);
  const pressure = createPingPong(gl, FLUID_SIZE, FLUID_SIZE, smooth);
  const divergence = createTarget(gl, FLUID_SIZE, FLUID_SIZE, smooth);
  const emptyVao = gl.createVertexArray();

  const pointer = { x: 0, y: 0, px: 0, py: 0, seen: false, moved: false, at: 0 };
  const gaze = { x: 0, y: 0 };
  const view = { x: center[0], y: center[1], scale };
  let burst = 0;

  const onMove = (event) => {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = 1 - (event.clientY - box.top) / box.height;
    const now = performance.now();
    if (!pointer.moved) {
      const fresh = !pointer.seen || now - pointer.at > 180;
      pointer.px = fresh ? x : pointer.x;
      pointer.py = fresh ? y : pointer.y;
    }
    Object.assign(pointer, { x, y, seen: true, moved: true, at: now });
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const pass = (program, target, setup) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(program.program);
    if (program.u.uPx) gl.uniform2f(program.u.uPx, 1 / FLUID_SIZE, 1 / FLUID_SIZE);
    setup(program.u);
    quad();
  };

  const stepFluid = (delta) => {
    const aspect = canvas.width / canvas.height;
    if (pointer.moved) {
      const dx = (pointer.x - pointer.px) * canvas.clientWidth;
      const dy = (pointer.y - pointer.py) * canvas.clientHeight;
      const speed = Math.min(Math.hypot(dx, dy) / 15, 1);
      pass(fluid.splat, velocity.write, (u) => {
        bindTexture(gl, 0, velocity.read.texture, u.uA);
        gl.uniform4f(u.uLine, pointer.px, pointer.py, pointer.x, pointer.y);
        gl.uniform3f(u.uForce, dx * speed * 3, dy * speed * 3, 0.9);
        gl.uniform1f(u.uRadius, 0.0035);
        gl.uniform1f(u.uAspect, aspect);
      });
      velocity.swap();
      pointer.moved = false;
    }
    pass(fluid.divergence, divergence, (u) => bindTexture(gl, 0, velocity.read.texture, u.uA));
    for (let i = 0; i < PRESSURE_STEPS; i += 1) {
      pass(fluid.pressure, pressure.write, (u) => {
        bindTexture(gl, 0, pressure.read.texture, u.uA);
        bindTexture(gl, 1, divergence.texture, u.uB);
      });
      pressure.swap();
    }
    pass(fluid.project, velocity.write, (u) => {
      bindTexture(gl, 0, pressure.read.texture, u.uA);
      bindTexture(gl, 1, velocity.read.texture, u.uB);
    });
    velocity.swap();
    pass(fluid.advect, velocity.write, (u) => {
      bindTexture(gl, 0, velocity.read.texture, u.uA);
      gl.uniform1f(u.uDelta, delta);
    });
    velocity.swap();
  };

  const matrices = (time) => {
    const targetX = pointer.seen ? pointer.x * 2 - 1 : 0;
    const targetY = pointer.seen ? pointer.y * 2 - 1 : 0;
    gaze.x += (targetX - gaze.x) * 0.05;
    gaze.y += (targetY - gaze.y) * 0.05;
    const yaw = -0.3 + Math.sin(time * 0.22) * 0.16 + gaze.x * 0.22;
    const pitch = 0.2 + Math.cos(time * 0.17) * 0.07 - gaze.y * 0.16;
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const rot = new Float32Array([cy, sp * sy, -cp * sy, 0, 0, cp, sp, 0, sy, -sp * cy, cp * cy, 0, 0, 0, -6, 1]);
    const aspect = canvas.width / canvas.height;
    const zoom = 3.45 * view.scale * Math.min(1, aspect * 1.05);
    const proj = new Float32Array([zoom / aspect, 0, 0, 0, 0, zoom, 0, 0, -view.x, -view.y, -1.02, -1, 0, 0, -0.2, 0]);
    const r3 = new Float32Array([rot[0], rot[1], rot[2], rot[4], rot[5], rot[6], rot[8], rot[9], rot[10]]);
    const inv = new Float32Array([r3[0], r3[3], r3[6], r3[1], r3[4], r3[7], r3[2], r3[5], r3[8]]);
    return { full: mul(proj, rot), r3, inv };
  };

  const step = (time, delta) => {
    const { full, inv } = matrices(time);
    gl.disable(gl.BLEND);
    stepFluid(delta);
    pass(sim, position.write, (u) => {
      bindTexture(gl, 0, position.read.texture, u.uPos);
      bindTexture(gl, 1, originTarget.texture, u.uOrigin);
      bindTexture(gl, 2, velocity.read.texture, u.uFlow);
      gl.uniformMatrix4fv(u.uView, false, full);
      gl.uniformMatrix3fv(u.uUnrotate, false, inv);
      gl.uniform2fv(u.uBlade, corners);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uStep, delta * 60);
    });
    position.swap();
  };

  const render = (time) => {
    const { full, r3 } = matrices(time);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(draw.program);
    gl.bindVertexArray(emptyVao);
    bindTexture(gl, 0, position.read.texture, draw.u.uPos);
    bindTexture(gl, 1, originTarget.texture, draw.u.uOrigin);
    gl.uniformMatrix4fv(draw.u.uView, false, full);
    gl.uniformMatrix3fv(draw.u.uRotate, false, r3);
    gl.uniform2fv(draw.u.uBlade, corners);
    gl.uniform1f(draw.u.uTime, time);
    gl.uniform1f(draw.u.uSide, particles);
    gl.uniform1f(draw.u.uSize, Math.min(canvas.height, canvas.width) * 0.0165 * view.scale * (320 / particles));
    gl.drawArrays(gl.POINTS, 0, total);
  };

  const frame = (time, delta) => {
    fitCanvas(canvas, 2);
    if (burst > 0) {
      const a = burst * 2.4;
      Object.assign(pointer, { px: pointer.x, py: pointer.y, x: 0.5 + view.x / 2 + Math.cos(a) * 0.2, y: 0.5 + view.y / 2 + Math.sin(a) * 0.25, seen: true, moved: true });
      burst -= 1;
    }
    step(time, delta);
    render(time);
  };
  const still = () => {
    fitCanvas(canvas, 2);
    for (let i = 0; i < 150; i += 1) step(0, 1 / 30);
    render(0);
  };
  const stop = runWhileVisible(canvas, frame, { still });

  return {
    /** Stirs the emblem once, for example after a confirmed transaction. */
    burst() { burst = 18; },
    setCenter(x, y, nextScale = view.scale) { Object.assign(view, { x, y, scale: nextScale }); },
    destroy() {
      stop();
      window.removeEventListener('pointermove', onMove);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
