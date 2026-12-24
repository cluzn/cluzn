// A mind above a chip: a brain drawn in light, made of six parts that drift apart and lock together,
// fed by sparks and digits that rise from the glowing core.
import * as THREE from 'three';
import { GLOW, clamp01, createStage, seeded } from './stage.js';

// How far each part drifts when the brain opens: front, crown, back, side, cerebellum, stem.
const DRIFTS = [[-0.62, 0.16, 0], [0.06, 0.50, 0], [0.66, 0.12, 0], [-0.12, -0.24, 0.5], [0.58, -0.34, 0], [0.12, -0.42, 0]];

/** Reads the ready-made point cloud (see scripts/bake-brain.mjs). */
async function loadBrain(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Brain data: ${response.status}`);
  const buffer = await response.arrayBuffer();
  const [nodeCount, count, edgeCount] = new Uint32Array(buffer, 0, 3);
  const view = new DataView(buffer);
  const points = Array.from({ length: count }, (_, i) => {
    const at = 12 + i * 8;
    const [x, y, z] = [0, 2, 4].map((k) => (view.getInt16(at + k, true) / 32767) * 2);
    return { x, y, z, part: view.getUint8(at + 6), fold: view.getUint8(at + 7) / 255 };
  });
  const from = 12 + count * 8;
  const edges = Array.from({ length: edgeCount }, (_, i) => [points[view.getUint16(from + i * 4, true)], points[view.getUint16(from + i * 4 + 2, true)]]);
  return { nodes: points.slice(0, nodeCount), dust: points.slice(nodeCount), edges };
}

const DRIFT = `
  uniform vec3 uDrift[6]; uniform float uOpen, uTime, uBreath;
  vec3 apart(vec3 p, float part, float side) {
    int i = int(part + 0.5);
    vec3 d = uDrift[0];
    if (i == 1) d = uDrift[1]; else if (i == 2) d = uDrift[2]; else if (i == 3) d = uDrift[3]; else if (i == 4) d = uDrift[4]; else if (i == 5) d = uDrift[5];
    float w = clamp(uOpen * 1.5 - part * 0.09, 0.0, 1.0);
    w = w * w * (3.0 - 2.0 * w);
    d.z *= side;
    d.z += side * 0.42 * step(part, 4.5);
    float a = w * 0.35 * (part - 2.0) * 0.4;
    p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy;
    return p * (1.0 + 0.012 * sin(uTime * 1.4 + part)) + d * w * 0.95 + normalize(d + 1e-4) * uBreath * 0.03 * sin(uTime * 0.9 + part * 1.3);
  }`;

function digits() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.beginPath();
  g.ellipse(32, 32, 12, 20, 0, 0, Math.PI * 2);
  g.moveTo(86, 20);
  g.lineTo(97, 12);
  g.lineTo(97, 52);
  g.stroke();
  return new THREE.CanvasTexture(c);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ center?: [number, number], zoom?: number, source?: string }} options
 * @returns {{ setProgress(v: number): void, setCenter(x: number, y: number): void, setEnergy(v: number | null): void, destroy(): void } | null}
 *   setEnergy(0..1): how hard it is thinking, for example while an answer streams. null: its own calm rhythm.
 */
export function createMind(canvas, { center = [0, 0], zoom = 1, source = '/assets/brain.bin' } = {}) {
  let forced = null;
  const api = createStage(canvas, {
    fov: 28,
    glow: 0.5,
    cut: 0.8,
    center,
    build(stage) {
      const { scene, camera, pointer } = stage;
      const random = seeded(5);
      const world = new THREE.Group();
      scene.add(world);
      let shownAt = Infinity;
      const common = {
        uTime: { value: 0 }, uOpen: { value: 0 }, uBreath: { value: 1 }, uEnergy: { value: 0.4 }, uPx: { value: 1 }, uFar: { value: 11.6 }, uShow: { value: 0 },
        uDrift: { value: DRIFTS.map((d) => new THREE.Vector3(...d)) },
      };
      const glowing = (vertexShader, fragmentShader, extra = {}) => new THREE.ShaderMaterial({ ...GLOW, uniforms: { ...common, ...extra }, vertexShader, fragmentShader });
      const geometry = (attributes) => {
        const g = new THREE.BufferGeometry();
        for (const [name, [data, size]] of Object.entries(attributes)) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data), size));
        return g;
      };

      // ---- the brain
      const brain = new THREE.Group();
      brain.position.y = 2.45;
      brain.scale.setScalar(1.22);
      world.add(brain);
      const fill = ({ nodes, dust, edges }) => {
        const e = { position: [], aPart: [], aRun: [] };
        for (const [a, b] of edges) {
          const start = random();
          const pace = 0.25 + random() * 0.75;
          [[a, 0], [b, 1]].forEach(([n, at]) => {
            e.position.push(n.x, n.y, n.z);
            e.aPart.push(n.part, Math.sign(n.z) || 1);
            e.aRun.push(at, start, pace);
          });
        }
        const lines = new THREE.LineSegments(geometry({ position: [e.position, 3], aPart: [e.aPart, 2], aRun: [e.aRun, 3] }), glowing(`
          attribute vec2 aPart; attribute vec3 aRun; varying vec3 vRun; varying float vFar;
          uniform float uFar;
          ${DRIFT}
          void main() { vRun = aRun; vec4 v = modelViewMatrix * vec4(apart(position, aPart.x, aPart.y), 1.0); vFar = clamp((-v.z - uFar) / 2.6, 0.0, 1.0); gl_Position = projectionMatrix * v; }`, `
          uniform float uTime, uEnergy, uShow; varying vec3 vRun; varying float vFar;
          void main() {
            float cycle = fract(uTime * vRun.z * (0.28 + uEnergy * 0.5) + vRun.y);
            float head = cycle * 3.2 - 0.3;
            float pulse = exp(-pow((vRun.x - head) * 5.0, 2.0));
            vec3 c = mix(vec3(1.0, 0.64, 0.17), vec3(0.26, 0.14, 0.02), vFar) * (0.10 + 0.12 * uEnergy);
            c += mix(vec3(1.0, 0.86, 0.50), vec3(0.22, 1.0, 0.55), step(0.72, vRun.y)) * pulse * (0.8 + 1.7 * uEnergy) * (1.0 - 0.6 * vFar);
            c *= uShow;
            gl_FragColor = vec4(c, 1.0);
          }`));
        brain.add(lines);
        const points = [...dust.map((n) => [n, 0]), ...nodes.map((n) => [n, 1])];
        const cloud = new THREE.Points(geometry({
          position: [points.flatMap(([n]) => [n.x, n.y, n.z]), 3],
          aPart: [points.flatMap(([n]) => [n.part, Math.sign(n.z) || 1]), 2],
          aLook: [points.flatMap(([n, big]) => [big, 1 - n.fold, random()]), 3],
        }), glowing(`
          attribute vec2 aPart; attribute vec3 aLook; uniform float uPx, uEnergy, uFar, uShow; varying vec3 vC;
          ${DRIFT}
          void main() {
            vec4 v = modelViewMatrix * vec4(apart(position, aPart.x, aPart.y), 1.0);
            float far = clamp((-v.z - uFar) / 2.6, 0.0, 1.0);
            float twinkle = 0.6 + 0.4 * sin(uTime * (1.0 + aLook.z * 3.0) + aLook.z * 40.0);
            vec3 ridge = mix(vec3(0.11, 0.058, 0.008), vec3(1.0, 0.66, 0.18), pow(aLook.y, 5.0));
            vC = mix(ridge * 0.62, vec3(1.0, 0.78, 0.34) * 0.34, aLook.x) * twinkle * (1.0 - 0.72 * far) * (0.75 + 0.6 * uEnergy);
            if (aLook.z > 0.965) vC = vec3(0.22, 1.0, 0.55) * (1.2 + uEnergy) * twinkle;
            vC *= uShow;
            gl_Position = projectionMatrix * v;
            gl_PointSize = uPx * mix(0.014 + 0.012 * aLook.y, 0.032, aLook.x) / gl_Position.w;
          }`, 'varying vec3 vC; void main() { gl_FragColor = vec4(vC * smoothstep(0.5, 0.12, length(gl_PointCoord - 0.5)), 1.0); }'));
        brain.add(cloud);
      };
      loadBrain(source).then((data) => {
        if (stage.dead) return;
        fill(data);
        shownAt = common.uTime.value;
        stage.refresh();
      }).catch((error) => console.warn(error.message));

      // ---- chip and board
      const metal = new THREE.MeshPhysicalMaterial({ color: 0x17513a, roughness: 0.42, metalness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.4 });
      const legsGreen = new THREE.MeshStandardMaterial({ color: 0x22c57c, roughness: 0.38, metalness: 0.45, emissive: 0x053a22 });
      const lamp = new THREE.DirectionalLight(0xffe7b8, 2.2);
      lamp.position.set(-5, 6, 5);
      const rim = new THREE.DirectionalLight(0x9dffcc, 1.2);
      rim.position.set(6, 4, 3);
      scene.add(lamp, rim);
      const box = (w, h, d, material, x, y, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        m.position.set(x, y, z);
        world.add(m);
        return m;
      };
      box(4.4, 0.34, 4.4, metal, 0, -0.17, 0);
      const die = box(1.55, 0.08, 1.55, metal, 0, 0.03, 0);
      const pins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.09, 0.46), legsGreen, 76);
      const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.30, 0.09), legsGreen, 76);
      const m4 = new THREE.Matrix4();
      const spin = new THREE.Matrix4();
      for (let i = 0; i < 76; i += 1) {
        const side = Math.floor(i / 19);
        const along = ((i % 19) - 9) * 0.215;
        spin.makeRotationY((side * Math.PI) / 2);
        pins.setMatrixAt(i, m4.makeTranslation(along, -0.16, 2.38).premultiply(spin));
        legs.setMatrixAt(i, m4.makeTranslation(along, -0.33, 2.58).premultiply(spin));
      }
      world.add(pins, legs);
      const PARTS_ON_BOARD = 260;
      const board = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x1f5a41, roughness: 0.6, metalness: 0.35 }), PARTS_ON_BOARD);
      for (let i = 0; i < PARTS_ON_BOARD; i += 1) {
        const a = random() * Math.PI * 2;
        const r = 3.7 + random() ** 1.6 * 5.5;
        const [w, d] = random() < 0.5 ? [0.2 + random() * 0.9, 0.14 + random() * 0.3] : [0.14 + random() * 0.3, 0.2 + random() * 0.9];
        const h = 0.05 + random() * 0.22;
        board.setMatrixAt(i, m4.makeScale(w, h, d).setPosition(Math.cos(a) * r, -0.5 + h / 2, Math.sin(a) * r));
        board.setColorAt(i, new THREE.Color().setScalar(0.5 + 0.5 * Math.exp(-(r - 3) * 0.5)));
      }
      world.add(board);

      // Copper paths from the core to the pins and out over the board. Light runs along them both ways.
      const t = { position: [], aPath: [] };
      const path = (dots, seed) => {
        let length = 0;
        const total = dots.slice(1).reduce((s, d, i) => s + Math.hypot(d[0] - dots[i][0], d[2] - dots[i][2]), 0);
        for (let i = 1; i < dots.length; i += 1) {
          const [a, b] = [dots[i - 1], dots[i]];
          const step = Math.hypot(b[0] - a[0], b[2] - a[2]);
          const nx = (-(b[2] - a[2]) / step) * 0.013;
          const nz = ((b[0] - a[0]) / step) * 0.013;
          const quad = [[a, -1, length], [a, 1, length], [b, 1, length + step], [a, -1, length], [b, 1, length + step], [b, -1, length + step]];
          for (const [p, s, at] of quad) {
            t.position.push(p[0] + nx * s, p[1], p[2] + nz * s);
            t.aPath.push(at / total, seed, total);
          }
          length += step;
        }
      };
      for (let side = 0; side < 4; side += 1) {
        const [c, s] = [Math.cos((side * Math.PI) / 2), Math.sin((side * Math.PI) / 2)];
        const rot = ([x, y, z]) => [x * c + z * s, y, -x * s + z * c];
        for (let i = 0; i < 19; i += 1) {
          const outer = i < 2 || i > 16; // these would cross at the corners
          const from = (i - 9) * 0.078;
          const to = (i - 9) * 0.215 + (random() - 0.5) * 0.04;
          const bend = Math.abs(to - from);
          const reach = 2.05 - (random() < 0.35 ? random() * 0.5 : 0);
          const first = 0.95 + (9 - Math.abs(i - 9)) * 0.028;
          if (!outer) path([[from, 0.012, 0.79], [from, 0.012, first], [to, 0.012, Math.min(first + bend, reach - 0.05)], [to, 0.012, reach]].map(rot), random());
          if (i % 2 === 0) {
            const out = 3.2 + random() * 1.5;
            const slip = (random() - 0.5) * 2.4;
            path([[to, -0.47, 2.6], [to, -0.47, out], [to + slip, -0.47, out + Math.abs(slip) + 0.05], [to + slip, -0.47, 7.5]].map(rot), random());
          }
        }
      }
      world.add(new THREE.Mesh(geometry({ position: [t.position, 3], aPath: [t.aPath, 3] }), glowing(`
        attribute vec3 aPath; varying vec3 vPath; varying float vR;
        void main() { vPath = aPath; vR = length(position.xz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, `
        uniform float uTime, uEnergy; varying vec3 vPath; varying float vR;
        void main() {
          float dir = vPath.y > 0.3 ? 1.0 : -1.0;
          float run = fract(vPath.x * dir * -1.0 + uTime * (0.22 + 0.5 * uEnergy) * (0.6 + vPath.y) + vPath.y * 9.0);
          float tail = pow(run, 9.0);
          vec3 c = vec3(0.62, 0.40, 0.09) * 0.75 + mix(vec3(1.0, 0.86, 0.46), vec3(0.22, 1.0, 0.55), step(0.62, fract(vPath.y * 7.0))) * tail * 1.9;
          gl_FragColor = vec4(c * exp(-max(vR - 2.0, 0.0) * 0.52), 1.0);
        }`, {})));
      world.children.at(-1).material.side = THREE.DoubleSide;

      // The core on the die.
      const core = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), glowing('varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', `
        varying vec2 vAt; uniform float uTime, uEnergy;
        void main() {
          vec2 a = abs(vAt); float d = max(a.x, a.y);
          float rings = smoothstep(0.03, 0.0, abs(d - 0.94)) + smoothstep(0.022, 0.0, abs(d - 0.66)) * 0.8 + smoothstep(0.02, 0.0, abs(d - 0.42));
          vec2 g = abs(fract(vAt * 9.0) - 0.5); float grid = smoothstep(0.44, 0.5, max(g.x, g.y)) * smoothstep(0.95, 0.3, d);
          float wave = 0.5 + 0.5 * sin(d * 16.0 - uTime * (3.0 + 5.0 * uEnergy));
          float hot = exp(-dot(vAt, vAt) * 7.0) * (1.5 + 1.6 * uEnergy);
          gl_FragColor = vec4(vec3(1.0, 0.68, 0.20) * (rings * 0.9 + grid * 0.32 * wave) + vec3(0.14, 1.0, 0.50) * hot + vec3(0.70, 1.0, 0.82) * hot * hot * 0.35, 1.0);
        }`));
      core.position.y = 0.078;
      world.add(core);
      die.renderOrder = -1;

      // ---- sparks and digits rising from the core
      const RISE = 520;
      const r = { position: [], aSeed: [] };
      for (let i = 0; i < RISE; i += 1) {
        const a = random() * Math.PI * 2;
        r.position.push(Math.cos(a), 0, Math.sin(a));
        r.aSeed.push(random(), random(), random(), i % 9 === 0 ? 1 : 0);
      }
      world.add(new THREE.Points(geometry({ position: [r.position, 3], aSeed: [r.aSeed, 4] }), glowing(`
        attribute vec4 aSeed; uniform float uTime, uEnergy, uPx; varying vec4 vC; varying vec2 vKind;
        void main() {
          float life = fract(aSeed.x + uTime * (0.045 + 0.05 * aSeed.y) * (0.8 + 0.8 * uEnergy));
          float spread = mix(0.10, mix(0.7, 2.5, aSeed.z), smoothstep(0.0, 0.75, life));
          float turn = uTime * 0.22 * (aSeed.y - 0.4) + life * 2.2;
          vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xz * spread;
          vec4 v = modelViewMatrix * vec4(q.x, 0.1 + life * 4.6, q.y, 1.0);
          float show = smoothstep(0.0, 0.06, life) * smoothstep(1.0, 0.72, life);
          vec3 c = mix(vec3(1.0, 0.66, 0.18), vec3(0.20, 1.0, 0.55), step(0.62, fract(aSeed.z * 17.0)));
          vC = vec4(c * show * mix(1.5, 0.85, aSeed.w), 1.0);
          vKind = vec2(aSeed.w, step(0.5, fract(aSeed.y * 13.0 + floor(uTime * 0.7 + aSeed.x * 5.0) * 0.37)));
          gl_Position = projectionMatrix * v;
          gl_PointSize = uPx * mix(0.022 + 0.03 * aSeed.y * aSeed.y, 0.21 + 0.09 * aSeed.y, aSeed.w) / gl_Position.w;
        }`, `
        uniform sampler2D uDigits; varying vec4 vC; varying vec2 vKind;
        void main() {
          float a = vKind.x > 0.5 ? texture2D(uDigits, vec2((gl_PointCoord.x + vKind.y) * 0.5, 1.0 - gl_PointCoord.y)).a : smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
          gl_FragColor = vec4(vC.rgb * a, 1.0);
        }`, { uDigits: { value: digits() } })));
      // A column of light between core and brain.
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.16, 1.75, 40, 1, true).translate(0, 0.95, 0), glowing('varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        'varying vec2 vAt; uniform float uTime, uEnergy; void main() { float s = 0.7 + 0.3 * sin(vAt.x * 60.0 + uTime * 1.5) * sin(vAt.y * 9.0 - uTime * 4.0); gl_FragColor = vec4(vec3(0.18, 1.0, 0.52) * pow(clamp(1.0 - vAt.y, 0.0, 1.0), 1.8) * s * (0.10 + 0.16 * uEnergy), 1.0); }'));
      beam.material.side = THREE.DoubleSide;
      world.add(beam);

      let energy = 0.4;
      let open = 0;
      const run = (time, delta) => {
        const calm = 0.35 + 0.18 * Math.sin(time * 0.8) * Math.sin(time * 0.31);
        energy += ((forced ?? calm) - energy) * Math.min(delta * 5, 1);
        // Every eleven seconds the parts open and lock again. Scrolling opens them further.
        const cycle = (time % 11) / 11;
        const own = cycle > 0.55 && cycle < 0.95 ? Math.sin(((cycle - 0.55) / 0.4) * Math.PI) ** 2 * 0.42 : 0;
        const wanted = Math.max(own, Math.sin(clamp01(stage.progress) * Math.PI) ** 2 * 0.85);
        open += (wanted - open) * Math.min(delta * 3, 1);
        Object.assign(common.uTime, { value: time });
        common.uOpen.value = open;
        common.uEnergy.value = energy;
        common.uShow.value = stage.still && shownAt < Infinity ? 1 : clamp01((time - shownAt) / 1.4);
        common.uPx.value = stage.canvas.height * 1.9;
        common.uFar.value = (stage.narrow ? 17 : 13.6) / zoom - 1.6;
        brain.rotation.y = -0.34 + Math.sin(time * 0.23) * 0.42 + pointer.sx * 0.35;
        brain.rotation.x = 0.06 - pointer.sy * 0.16;
        brain.position.y = 2.5 + Math.sin(time * 0.7) * 0.06 + open * 0.35;
        const angle = -0.72 + (stage.progress - 0.5) * 0.5 + pointer.sx * 0.06;
        const far = (stage.narrow ? 17 : 13.6) / zoom;
        const height = 0.36 + pointer.sy * 0.03;
        camera.position.set(Math.sin(angle) * Math.cos(height) * far, 1.45 + Math.sin(height) * far * 0.72, Math.cos(angle) * Math.cos(height) * far);
        camera.lookAt(0, 1.6 + open * 0.2, 0);
        world.rotation.y = 0;
        brain.rotation.y += angle;
      };
      return {
        update: run,
        settle() {
          for (let i = 0; i < 60; i += 1) run(2 + i / 60, 1 / 30);
        },
      };
    },
  });
  if (!api) return null;
  return { setProgress: api.setProgress, setCenter: api.setCenter, setEnergy(v) { forced = v === null ? null : clamp01(v); }, destroy: api.destroy };
}
