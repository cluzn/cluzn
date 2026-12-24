// Agents that build with glass blocks. Blocks lift off, travel under an agent's light beam and lock
// into another stack, all day long. Scrolling pulls the stacks apart and lets them close again.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLOW, clamp01, createStage, ease, seeded } from './stage.js';
import { createBot, releaseBots } from './bot.js';

const STACKS = [
  { size: 3, at: [1.75, 0, 0], open: 6 },
  { size: 2, at: [-2.35, 0, 0.55], open: 2 },
  { size: 1, at: [-4.75, 0, 1.0], open: 0 },
  { size: 1, at: [-1.55, 0, 3.0], open: 1 },
  { size: 1, at: [4.7, 0, 2.2], open: 0 },
];
const NARROW = [[0.75, 0, -0.6], [-1.75, 0, 1.6], [-2.3, 0, -1.1], [0.2, 0, 3.4], [2.3, 0, 2.6]];

function blockMaterial() {
  const material = new THREE.MeshPhysicalMaterial({ roughness: 0.28, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, color: 0xffffff });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aState;\nvarying vec2 vState;\nvarying vec3 vBox;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvState = aState;\nvBox = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vState;\nvarying vec3 vBox;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 q = abs(vBox) / 0.46;
        float hi = max(q.x, max(q.y, q.z)), lo = min(q.x, min(q.y, q.z)), mid = q.x + q.y + q.z - hi - lo;
        float edge = smoothstep(0.62, 1.0, mid);
        float core = 1.0 - smoothstep(0.0, 1.15, length(vec2(mid, lo)));
        float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0);
        vec3 green = vec3(0.10, 0.86, 0.46), gold = vec3(1.0, 0.70, 0.22);
        vec3 tint = mix(green, gold, vState.y);
        totalEmissiveRadiance += tint * (edge * edge * (0.62 + vState.x * 2.6) + fres * 0.16 + core * (0.035 + vState.x * 0.5));
        diffuseColor.rgb = mix(vec3(0.012, 0.200, 0.110), vec3(0.60, 0.300, 0.030), vState.y) * (0.65 + 0.7 * core);`);
  };
  return material;
}

function floorMaterial() {
  return new THREE.ShaderMaterial({
    ...GLOW,
    uniforms: { uTime: { value: 0 }, uWaves: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0)) } },
    vertexShader: 'varying vec2 vAt; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 vAt; uniform float uTime; uniform vec4 uWaves[6];
      void main() {
        vec2 cell = fract(vAt / 0.62) - 0.5;
        float px = fwidth(vAt.x) + fwidth(vAt.y);
        float dot_ = smoothstep(0.075 + px, 0.045, length(cell));
        float ring = 0.0;
        for (int i = 0; i < 6; i++) {
          float age = uTime - uWaves[i].z, r = length(vAt - uWaves[i].xy);
          if (age > 0.0 && age < 3.0) ring += exp(-pow((r - age * 2.7) * 2.0, 2.0)) * (1.0 - age / 3.0);
        }
        float fade = exp(-dot(vAt, vAt) * 0.018);
        vec3 c = vec3(0.20, 0.85, 0.52) * dot_ * 0.42 + mix(vec3(0.1, 0.9, 0.5), vec3(1.0, 0.80, 0.34), 0.35) * ring * (dot_ * 2.4 + 0.045);
        c += vec3(0.02, 0.10, 0.06) * exp(-dot(vAt, vAt) * 0.05);
        gl_FragColor = vec4(c * fade, 1.0);
      }`,
  });
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ center?: [number, number], zoom?: number }} options
 * @returns {{ setProgress(v: number): void, setCenter(x: number, y: number): void, pulse(): void, destroy(): void } | null}
 *   pulse(): every block flashes green once, for example after a confirmed transaction.
 */
export function createAgents(canvas, { center = [0, 0], zoom = 1 } = {}) {
  let pulseAll = 0;
  const api = createStage(canvas, {
    fov: 26,
    glow: 0.55,
    cut: 0.9,
    center,
    build(stage) {
      const { scene, camera, pointer } = stage;
      const random = seeded(11);
      const world = new THREE.Group();
      scene.add(world);
      const sun = new THREE.DirectionalLight(0xfff0cc, 1.5);
      sun.position.set(-4, 8, 6);
      scene.add(sun);

      const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), floorMaterial());
      floor.position.y = -0.52;
      floor.renderOrder = -1;
      world.add(floor);
      const waves = floor.material.uniforms.uWaves.value;
      let wave = 0;

      const homes = STACKS.map((s) => new THREE.Vector3(...s.at));
      const slots = [];
      STACKS.forEach((s, stack) => {
        for (let y = 0; y < s.size; y += 1) {
          for (let z = 0; z < s.size; z += 1) {
            for (let x = 0; x < s.size; x += 1) slots.push({ stack, x, y, z, block: null, booked: false, edge: s.size });
          }
        }
      });
      const above = (s) => slots.find((o) => o.stack === s.stack && o.x === s.x && o.z === s.z && o.y === s.y + 1);
      const below = (s) => slots.find((o) => o.stack === s.stack && o.x === s.x && o.z === s.z && o.y === s.y - 1);
      const place = (slot, out) => {
        const half = (slot.edge - 1) / 2;
        const gap = 1.04 + stage.spread * 0.62;
        const twist = stage.spread * 0.5 * (slot.y - half);
        const x = (slot.x - half) * gap;
        const z = (slot.z - half) * gap;
        return out.set(x * Math.cos(twist) - z * Math.sin(twist), slot.y * gap, x * Math.sin(twist) + z * Math.cos(twist)).add(homes[slot.stack]);
      };
      stage.spread = 0;

      const blocks = [];
      STACKS.forEach((s, stack) => {
        const own = slots.filter((o) => o.stack === stack);
        const top = own.filter((o) => o.y === s.size - 1).sort(() => random() - 0.5).slice(0, s.open);
        own.filter((o) => !top.includes(o)).forEach((slot) => {
          const block = { slot, from: null, to: null, start: 0, length: 1, flash: 0, gold: random() < 0.2 ? 0 : 1, push: new THREE.Vector3(), spin: 0, at: new THREE.Vector3() };
          slot.block = block;
          blocks.push(block);
        });
      });
      const geometry = new RoundedBoxGeometry(0.92, 0.92, 0.92, 4, 0.085);
      const state = new THREE.InstancedBufferAttribute(new Float32Array(blocks.length * 2), 2).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aState', state);
      const mesh = new THREE.InstancedMesh(geometry, blockMaterial(), blocks.length);
      mesh.frustumCulled = false;
      world.add(mesh);

      // Wire cages show every place a block can lock into.
      const cageGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.03, 1.03, 1.03));
      const cageMaterial = new THREE.LineBasicMaterial({ ...GLOW, color: new THREE.Color(0.62, 0.44, 0.14) });
      const cages = slots.map(() => {
        const line = new THREE.LineSegments(cageGeometry, cageMaterial);
        world.add(line);
        return line;
      });

      const SPARKS = 420;
      const sparks = { at: new Float32Array(SPARKS * 3), go: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS).fill(-9), next: 0 };
      const sparkGeometry = new THREE.BufferGeometry();
      sparkGeometry.setAttribute('position', new THREE.BufferAttribute(sparks.at, 3).setUsage(THREE.DynamicDrawUsage));
      sparkGeometry.setAttribute('aGo', new THREE.BufferAttribute(sparks.go, 3).setUsage(THREE.DynamicDrawUsage));
      sparkGeometry.setAttribute('aBorn', new THREE.BufferAttribute(sparks.life, 1).setUsage(THREE.DynamicDrawUsage));
      const sparkMaterial = new THREE.ShaderMaterial({
        ...GLOW,
        uniforms: { uTime: { value: 0 }, uSize: { value: 1 } },
        vertexShader: `attribute vec3 aGo; attribute float aBorn; uniform float uTime, uSize; varying float vLife;
          void main() { float age = uTime - aBorn; vLife = age > 0.0 && age < 1.5 ? 1.0 - age / 1.5 : 0.0;
            vec3 p = position + aGo * (1.0 - exp(-age * 2.6)) * 0.55 - vec3(0.0, age * age * 0.35, 0.0);
            gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0); gl_PointSize = vLife * uSize / gl_Position.w; }`,
        fragmentShader: `varying float vLife; void main() { float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vec3(0.25, 1.0, 0.58) * a * vLife * 2.4, 1.0); }`,
      });
      const sparkPoints = new THREE.Points(sparkGeometry, sparkMaterial);
      sparkPoints.frustumCulled = false;
      world.add(sparkPoints);
      const spray = (at, time, count) => {
        for (let i = 0; i < count; i += 1) {
          const n = sparks.next;
          sparks.next = (n + 1) % SPARKS;
          const a = random() * 6.283;
          sparks.at.set([at.x, at.y - 0.4, at.z], n * 3);
          sparks.go.set([Math.cos(a) * (1 + random() * 2), 0.6 + random() * 2.2, Math.sin(a) * (1 + random() * 2)], n * 3);
          sparks.life[n] = time;
        }
        for (const name of ['position', 'aGo', 'aBorn']) sparkGeometry.attributes[name].needsUpdate = true;
      };

      const beamMaterial = new THREE.ShaderMaterial({
        ...GLOW,
        side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 } },
        vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec2 vAt; uniform float uTime; void main() { float bands = 0.6 + 0.4 * sin(vAt.y * 26.0 + uTime * 9.0); gl_FragColor = vec4(mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 1.0, 0.72), vAt.y) * bands * 0.34, 1.0); }',
      });
      const bots = [0, 1, 2, 4].map((stack, i) => {
        const bot = createBot({ scale: i === 0 ? 1.12 : 0.92 });
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.5, 1, 28, 1, true).translate(0, -0.5, 0), beamMaterial);
        beam.visible = false;
        world.add(bot.root, beam);
        return { ...bot, beam, stack, job: null, at: homes[stack].clone().setY(4), speed: new THREE.Vector3(), scale: bot.root.scale.x };
      });

      let building = true;
      let nextMove = 0.8;
      const v1 = new THREE.Vector3();
      const v2 = new THREE.Vector3();
      const startMove = (time) => {
        const bot = bots.filter((b) => !b.job).sort(() => random() - 0.5)[0];
        if (!bot) return;
        const big = slots.filter((s) => s.stack === 0);
        const filled = big.filter((s) => s.block || s.booked).length;
        if (filled >= 27) building = false;
        if (filled <= 19) building = true;
        const free = (s) => s.block && !s.block.to && !s.block.from && !(above(s) && (above(s).block || above(s).booked));
        const empty = (s) => !s.block && !s.booked && (!below(s) || (below(s).block && !below(s).block.to));
        const sources = slots.filter((s) => free(s) && (s.stack === 0) !== building);
        const goals = slots.filter((s) => empty(s) && (s.stack === 0) === building);
        if (!sources.length || !goals.length) {
          building = !building;
          return;
        }
        const from = sources[Math.floor(random() * sources.length)];
        const to = goals[Math.floor(random() * goals.length)];
        const block = from.block;
        from.block = null;
        to.booked = true;
        Object.assign(block, { from, to, start: time + 0.95, length: 2.3 + random() * 0.5, spin: (random() < 0.5 ? -1 : 1) * Math.PI * 0.5 });
        bot.job = block;
      };

      const matrix = new THREE.Matrix4();
      const rotation = new THREE.Quaternion();
      const euler = new THREE.Euler();
      const one = new THREE.Vector3(1, 1, 1);
      const ray = new THREE.Raycaster();
      const near = new THREE.Vector3();
      const mouse = new THREE.Vector2();

      const simulate = (time, delta) => {
        // Open in the middle of the scroll, closed at both ends, with a slow breath on top.
        const wanted = Math.sin(clamp01(stage.progress) * Math.PI) ** 2 * 0.95 + 0.035 * (1 + Math.sin(time * 0.7));
        stage.spread += (wanted - stage.spread) * Math.min(delta * 3.5, 1);
        if (time > nextMove) {
          startMove(time);
          nextMove = time + 0.75 + random() * 0.6;
        }
        blocks.forEach((b, i) => {
          let turn = 0;
          if (b.to) {
            const t = clamp01((time - b.start) / b.length);
            const lift = ease(clamp01(t / 0.3));
            const travel = ease(clamp01((t - 0.18) / 0.62));
            const drop = ease(clamp01((t - 0.74) / 0.26));
            place(b.from, v1);
            place(b.to, v2);
            const high = Math.max(v1.y, v2.y) + 1.25;
            b.at.lerpVectors(v1, v2, travel);
            b.at.y = THREE.MathUtils.lerp(THREE.MathUtils.lerp(v1.y, high, lift), v2.y, drop);
            turn = b.spin * travel;
            b.flash = Math.max(b.flash, 0.35 * lift);
            if (t >= 1) {
              b.to.block = b;
              b.to.booked = false;
              b.slot = b.to;
              const bot = bots.find((o) => o.job === b);
              if (bot) bot.job = null;
              b.from = null;
              b.to = null;
              b.flash = 1;
              waves[wave].set(b.at.x, b.at.z, time, 0);
              wave = (wave + 1) % 6;
              spray(b.at, time, 26);
              turn = 0;
            }
          } else place(b.slot, b.at);
          b.flash = Math.max(b.flash - delta * 0.85, 0);
          // The cursor pushes blocks away; they spring back.
          ray.ray.closestPointToPoint(v1.copy(b.at).applyMatrix4(world.matrixWorld), near);
          v1.sub(near);
          const reach = clamp01(1 - v1.length() / 1.35) * pointer.force;
          v1.setLength(reach * 0.55).setZ(v1.z + reach * 0.5);
          b.push.lerp(v1, Math.min(delta * 6, 1));
          euler.set(b.push.y * 0.6, turn + b.push.x * 0.7, 0);
          matrix.compose(v2.copy(b.at).add(b.push), rotation.setFromEuler(euler), one);
          mesh.setMatrixAt(i, matrix);
          state.setXY(i, clamp01(b.flash + pulseAll + reach * 0.5), b.gold * (1 - pulseAll));
        });
        mesh.instanceMatrix.needsUpdate = true;
        state.needsUpdate = true;
        pulseAll = Math.max(pulseAll - delta * 0.7, 0);

        slots.forEach((s, i) => {
          cages[i].position.copy(place(s, v1));
          cages[i].visible = !s.block || stage.spread > 0.12;
        });
        const look = pointer.force > 0.3 ? ray.ray.at(9, new THREE.Vector3()) : null;
        for (const bot of bots) {
          const goal = v1;
          if (bot.job) goal.copy(bot.job.at).setY(bot.job.at.y + 1.75);
          else {
            const home = homes[bot.stack];
            const tall = STACKS[bot.stack].size;
            goal.set(home.x + Math.sin(time * 0.5 + bot.stack) * 0.35, tall * (1.04 + stage.spread * 0.62) + 0.95, home.z + Math.cos(time * 0.4 + bot.stack) * 0.3);
          }
          for (const other of bots) {
            if (other !== bot && other.at.distanceTo(bot.at) < 2.1) goal.add(v2.copy(bot.at).sub(other.at).setY(0.1).setLength(1.5));
          }
          bot.speed.addScaledVector(v2.copy(goal).sub(bot.at), delta * 44).multiplyScalar(Math.exp(-delta * 10));
          bot.at.addScaledVector(bot.speed, delta);
          bot.root.position.copy(bot.at);
          bot.root.rotation.z = -bot.speed.x * 0.05;
          bot.root.rotation.x = bot.speed.z * 0.04;
          bot.update(time, delta, look, bot.job ? 1 : 0);
          const over = bot.job && Math.hypot(bot.job.at.x - bot.at.x, bot.job.at.z - bot.at.z) < 0.85 && bot.at.y > bot.job.at.y + 0.9;
          bot.beam.visible = Boolean(over);
          if (over) {
            bot.beam.position.copy(bot.at).setY(bot.at.y - 0.62 * bot.scale);
            v2.copy(bot.job.at).setY(bot.job.at.y + 0.46).sub(bot.beam.position);
            bot.beam.scale.set(1, Math.max(v2.length(), 0.05), 1);
            bot.beam.quaternion.setFromUnitVectors(near.set(0, -1, 0), v2.normalize());
          }
        }
        floor.material.uniforms.uTime.value = time;
        sparkMaterial.uniforms.uTime.value = time;
        sparkMaterial.uniforms.uSize.value = stage.canvas.height * 0.16;
        beamMaterial.uniforms.uTime.value = time;
      };
      const aim = (time) => {
        const angle = -0.32 + (stage.progress - 0.5) * 0.7 + Math.sin(time * 0.16) * 0.07 + pointer.sx * 0.1;
        const far = (stage.narrow ? 24 : 21.5) / zoom;
        const height = 0.40 + pointer.sy * 0.04;
        camera.position.set(Math.sin(angle) * Math.cos(height) * far, Math.sin(height) * far + 1.2, Math.cos(angle) * Math.cos(height) * far);
        camera.lookAt(0, 1.75 + stage.spread * 0.5, 0);
        camera.updateMatrixWorld();
        ray.setFromCamera(mouse.set(pointer.sx, pointer.sy), camera);
      };
      return {
        layout() {
          homes.forEach((h, i) => h.set(...(stage.narrow ? NARROW[i] : STACKS[i].at)));
        },
        update(time, delta) {
          aim(time);
          simulate(time, delta);
        },
        settle() {
          for (let i = 0; i < 140; i += 1) {
            aim(i / 30);
            simulate(i / 30, 1 / 30);
          }
        },
      };
    },
  });
  if (!api) return null;
  return { setProgress: api.setProgress, setCenter: api.setCenter, pulse() { pulseAll = 1; }, destroy() { api.destroy(); releaseBots(4); } };
}
