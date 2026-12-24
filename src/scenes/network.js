// One agent, four stations. Light runs along the cables all the time. A station that is called
// unplugs, comes forward and locks back in; scrolling pulls all four apart and joins them again.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLOUR, GLOW, clamp01, createStage, ease, seeded } from './stage.js';
import { createBot, releaseBots } from './bot.js';

const WIDE = [[-4.35, 1.75, 0], [4.35, 1.75, 0], [-4.35, -1.75, 0], [4.35, -1.75, 0]];
const NARROW = [[-1.75, 4.0, 0], [1.75, 4.0, 0], [-1.75, -3.9, 0], [1.75, -3.9, 0]];

function hexPlate(radius, depth) {
  const s = new THREE.Shape(Array.from({ length: 6 }, (_, i) => new THREE.Vector2(Math.cos((i * Math.PI) / 3 + Math.PI / 6) * radius, Math.sin((i * Math.PI) / 3 + Math.PI / 6) * radius)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3 });
  g.translate(0, 0, -depth);
  return g;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ center?: [number, number], zoom?: number, onAnchors?: (points: { x: number, y: number, on: number }[]) => void }} options
 *   onAnchors: called every frame with the place of the four labels in CSS pixels, so the page can use real text.
 * @returns {{ setProgress(v: number): void, setCenter(x: number, y: number): void, setFocus(index: number | null): void, destroy(): void } | null}
 *   Stations: 0 Starter (coins and bars), 1 Invite (two agents, one ring), 2 Seat (lock), 3 Collateral (block in a cage).
 */
export function createNetwork(canvas, { center = [0, 0], zoom = 1, onAnchors } = {}) {
  let focus = null;
  const api = createStage(canvas, {
    fov: 26,
    glow: 0.6,
    cut: 0.85,
    center,
    build(stage) {
      const { scene, camera, pointer } = stage;
      const random = seeded(3);
      const world = new THREE.Group();
      scene.add(world);
      const sun = new THREE.DirectionalLight(0xfff0cc, 1.7);
      sun.position.set(-4, 7, 8);
      scene.add(sun);

      const bright = new THREE.MeshPhysicalMaterial({ color: 0xf5ac2a, metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 });
      const dark = new THREE.MeshPhysicalMaterial({ color: 0x14523a, roughness: 0.4, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.25 });
      const accent = new THREE.MeshPhysicalMaterial({ color: 0x12b86d, roughness: 0.28, metalness: 0.15, clearcoat: 1, emissive: 0x04341e });
      const coinGold = new THREE.MeshStandardMaterial({ color: 0xffbd3d, roughness: 0.36, metalness: 0.6, emissive: 0x3a2404 });
      const goldLight = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4dffa6).multiplyScalar(1.3) });
      const greenLight = new THREE.MeshBasicMaterial({ color: new THREE.Color(COLOUR.gold300).multiplyScalar(1.3) });
      const cageLight = new THREE.LineBasicMaterial({ ...GLOW, color: new THREE.Color(0.95, 0.68, 0.22) });
      const put = (parent, geometry, material, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(geometry, material);
        m.position.set(x, y, z);
        parent.add(m);
        return m;
      };

      const main = createBot({ body: true, scale: 1.18 });
      world.add(main.root);
      const halo = put(world, new THREE.PlaneGeometry(9, 9), new THREE.ShaderMaterial({
        ...GLOW,
        uniforms: { uTime: { value: 0 } },
        vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vAt; uniform float uTime;
          void main() {
            float r = length(vAt), a = atan(vAt.y, vAt.x);
            float ring = smoothstep(0.006, 0.0, abs(r - 0.40)) * step(0.0, sin(a * 3.0 + uTime * 0.5)) + smoothstep(0.004, 0.0, abs(r - 0.46)) * step(0.2, sin(a * 24.0 - uTime * 0.8)) * 0.7;
            float wave = fract(r * 1.6 - uTime * 0.16); wave = exp(-pow((wave - 0.5) * 16.0, 2.0)) * smoothstep(0.98, 0.35, r) * smoothstep(0.28, 0.45, r);
            gl_FragColor = vec4(vec3(0.90, 0.62, 0.18) * (ring * 0.75 + exp(-r * r * 7.0) * 0.16 + wave * 0.10), 1.0);
          }`,
      }), 0, 0, -1.2);

      // ---- the four stations
      const plate = hexPlate(1.22, 0.16);
      const outline = new THREE.EdgesGeometry(hexPlate(1.3, 0.02), 30);
      const coin = new THREE.CylinderGeometry(0.3, 0.3, 0.085, 40);
      const stations = [0, 1, 2, 3].map((index) => {
        const root = new THREE.Group();
        world.add(root);
        put(root, plate, dark, 0, 0, -0.35);
        const rim = new THREE.LineSegments(outline, new THREE.LineBasicMaterial({ ...GLOW, color: 0x000000 }));
        rim.position.z = -0.32;
        root.add(rim);
        const plug = put(root, new THREE.CylinderGeometry(0.13, 0.13, 0.34, 6).rotateZ(Math.PI / 2), accent);
        const show = new THREE.Group();
        root.add(show);
        return { index, root, rim, plug, show, out: 0, on: 0, at: new THREE.Vector3(), bots: 0, tick: () => {} };
      });
      {
        const { show } = stations[0];
        const coins = Array.from({ length: 6 }, (_, i) => put(show, coin, coinGold, -0.52, -0.55 + i * 0.1, 0.35));
        const flying = [0, 1, 2].map(() => put(show, coin, coinGold));
        const bars = [0.35, 0.58, 0.8, 1.08].map((h, i) => {
          const m = put(show, new RoundedBoxGeometry(0.2, 1, 0.2, 3, 0.04).translate(0, 0.5, 0), i === 3 ? bright : accent, 0.02 + i * 0.27, -0.6, 0.3);
          return { m, h };
        });
        stations[0].tick = (t, on) => {
          bars.forEach(({ m, h }, i) => { m.scale.y = h * (0.86 + 0.16 * Math.sin(t * 1.6 + i * 0.9) + on * 0.12); });
          coins.forEach((c, i) => { c.rotation.y = t * 0.5 + i; c.position.x = -0.52 + Math.sin(t * 0.8 + i * 0.7) * 0.012; });
          flying.forEach((c, i) => {
            const k = (t * 0.32 + i / 3) % 1;
            c.position.set(-0.52 + Math.sin(k * 5 + i) * 0.1 * (1 - k), 1.15 - ease(k) * 1.12, 0.35);
            c.rotation.set((1 - ease(k)) * 6, t, 0);
            c.scale.setScalar(clamp01(k * 6) * clamp01((1 - k) * 12));
          });
        };
      }
      {
        const { show } = stations[1];
        const pair = [-1, 1].map((side) => {
          const b = createBot({ scale: 0.56 });
          b.root.position.set(side * 0.58, 0.05, 0.45);
          show.add(b.root);
          return b;
        });
        const ring = put(show, new THREE.TorusGeometry(0.17, 0.035, 12, 40), goldLight, 0, -0.42, 0.55);
        const link = put(show, new THREE.TorusGeometry(0.17, 0.035, 12, 40), greenLight, 0, -0.42, 0.55);
        stations[1].bots = 2;
        const seen = [new THREE.Vector3(2.4, 0, 1.2), new THREE.Vector3(-2.4, 0, 1.2)];
        stations[1].tick = (t, on, delta) => {
          pair.forEach((b, i) => b.update(t + i, delta, seen[i].setY(Math.sin(t + i) * 0.4), on));
          const gap = 0.10 + 0.20 * (0.5 + 0.5 * Math.cos(t * 1.3)) ** 2;
          ring.position.x = -gap;
          link.position.x = gap;
          ring.rotation.set(0.5, t * 0.9, 0);
          link.rotation.set(0.5 + Math.PI / 2, t * 0.9, 0);
        };
      }
      {
        const { show } = stations[2];
        put(show, new RoundedBoxGeometry(0.98, 0.78, 0.42, 5, 0.1), bright, 0, -0.27, 0.35);
        const shackle = new THREE.Group();
        show.add(shackle);
        put(shackle, new THREE.TorusGeometry(0.29, 0.075, 14, 36, Math.PI), accent, 0, 0.36, 0.35);
        for (const x of [-0.29, 0.29]) put(shackle, new THREE.CylinderGeometry(0.075, 0.075, 0.36, 16), accent, x, 0.19, 0.35);
        const key = put(show, hexPlate(0.17, 0.07), goldLight, 0, -0.25, 0.64);
        const orbit = [0, 1, 2].map(() => put(show, new THREE.OctahedronGeometry(0.1), accent));
        stations[2].tick = (t) => {
          const k = (Math.sin(t * 0.9) + 1) / 2;
          shackle.position.y = ease(clamp01(k * 1.6 - 0.3)) * 0.24;
          shackle.rotation.y = ease(clamp01(k * 1.8 - 0.75)) * 0.7;
          key.rotation.z = shackle.rotation.y * 1.8;
          orbit.forEach((o, i) => {
            const a = t * 0.9 + (i * Math.PI * 2) / 3;
            o.position.set(Math.cos(a) * 0.95, 0.05 + Math.sin(a * 2) * 0.12, 0.35 + Math.sin(a) * 0.5);
            o.rotation.y = t * 2;
          });
        };
      }
      {
        const { show } = stations[3];
        const cage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.1, 1.1, 1.1)), cageLight);
        const inner = new THREE.Group();
        const cells = [];
        for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) cells.push({ m: put(inner, new RoundedBoxGeometry(0.42, 0.42, 0.42, 4, 0.05), cells.length === 5 ? accent : bright), d: new THREE.Vector3(x, y, z) });
        const tilt = new THREE.Group();
        tilt.position.z = 0.55;
        tilt.rotation.x = 0.42;
        tilt.add(cage, inner);
        show.add(tilt);
        stations[3].tick = (t, on) => {
          const gap = 0.235 + ease((Math.sin(t * 1.1) + 1) / 2) * 0.13 + on * 0.03;
          cells.forEach(({ m, d }) => m.position.copy(d).multiplyScalar(gap));
          tilt.rotation.y = t * 0.45;
          inner.rotation.y = Math.sin(t * 0.55) * 0.4;
        };
      }

      // ---- cables: flat ribbons whose light is drawn in the shader, so they can stretch freely
      const LANES = 4;
      const STEPS = 44;
      const cableMaterial = (seed) => new THREE.ShaderMaterial({
        ...GLOW,
        side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 }, uOn: { value: 0 }, uJoin: { value: 1 }, uSeed: { value: seed } },
        vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vAt; uniform float uTime, uOn, uJoin, uSeed;
          void main() {
            float side = abs(vAt.y * 2.0 - 1.0), line = smoothstep(0.62, 0.25, side);
            float a = fract(vAt.x * 1.0 - uTime * (0.30 + uSeed * 0.22 + uOn * 0.35) + uSeed * 7.0);
            float b = fract(vAt.x * 1.0 + uTime * (0.22 + uSeed * 0.16) + uSeed * 3.0);
            float go = pow(a, 16.0), back = pow(b, 20.0);
            float cut = smoothstep(uJoin - 0.01, uJoin - 0.05, vAt.x);
            vec3 c = vec3(0.62, 0.40, 0.09) * line * (0.55 + 0.8 * uOn);
            c += (vec3(1.0, 0.86, 0.46) * go + vec3(0.22, 1.0, 0.55) * back) * smoothstep(1.0, 0.0, side) * (1.5 + uOn * 1.8);
            c += vec3(0.30, 1.0, 0.60) * smoothstep(0.03, 0.0, abs(vAt.x - uJoin + 0.03)) * (1.0 - step(0.999, uJoin)) * line * 3.0;
            gl_FragColor = vec4(c * cut * smoothstep(0.0, 0.04, vAt.x), 1.0);
          }`,
      });
      const cables = stations.flatMap((s) => Array.from({ length: LANES }, (_, lane) => {
        const g = new THREE.PlaneGeometry(1, 1, STEPS, 1);
        g.attributes.position.setUsage(THREE.DynamicDrawUsage);
        const m = new THREE.Mesh(g, cableMaterial(random()));
        m.frustumCulled = false;
        world.add(m);
        return { s, lane, m };
      }));

      const DUST = 260;
      const dust = new THREE.BufferGeometry();
      dust.setAttribute('position', new THREE.BufferAttribute(new Float32Array(Array.from({ length: DUST * 3 }, (_, i) => (random() - 0.5) * [17, 11, 7][i % 3])), 3));
      const dustMaterial = new THREE.ShaderMaterial({
        ...GLOW,
        uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
        vertexShader: `uniform float uTime, uPx; varying vec3 vC;
          void main() { vec3 p = position; float s = fract(position.x * 7.13);
            p.y = mod(p.y + uTime * (0.10 + 0.15 * s) + 5.5, 11.0) - 5.5; p.x += sin(uTime * 0.3 + s * 20.0) * 0.3;
            vC = mix(vec3(1.0, 0.66, 0.18), vec3(0.20, 1.0, 0.55), step(0.7, s)) * (0.4 + 0.4 * sin(uTime * 2.0 + s * 60.0)) * smoothstep(5.5, 3.5, abs(p.y));
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); gl_PointSize = uPx * (0.03 + 0.05 * s) / gl_Position.w; }`,
        fragmentShader: 'varying vec3 vC; void main() { gl_FragColor = vec4(vC * smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)), 1.0); }',
      });
      world.add(new THREE.Points(dust, dustMaterial));

      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const looking = new THREE.Vector3();
      let auto = 0;
      const run = (time, delta) => {
        const homes = stage.narrow ? NARROW : WIDE;
        auto = Math.floor(time / 3.6) % 4;
        const active = focus ?? auto;
        const apart = Math.sin(clamp01(stage.progress) * Math.PI) ** 2;
        const k = Math.min(delta * 4.5, 1);
        stations.forEach((s, i) => {
          const chosen = i === active ? 1 : 0;
          // Unplug, come forward, plug in again.
          const beat = focus === null ? (time % 3.6) / 3.6 : clamp01((time - (s.since ?? -9)) / 1.5);
          if (focus !== null && chosen && s.on < 0.05) s.since = time;
          const loose = chosen ? Math.sin(clamp01(beat * 2.6) * Math.PI) ** 2 : 0;
          s.on += (chosen - s.on) * k;
          s.out += (Math.max(loose * 0.75, apart * 0.95) - s.out) * Math.min(delta * 7, 1);
          const h = homes[i];
          s.at.set(h[0], h[1], h[2]).multiplyScalar(1 + s.out * (stage.narrow ? 0.08 : 0.115));
          s.at.y += Math.sin(time * 0.9 + i * 1.7) * 0.07;
          s.at.z += s.on * 0.7 + apart * 0.6 * (i % 2 ? 1 : -1);
          const dx = pointer.sx * 6 - s.at.x;
          const dy = pointer.sy * 3.4 - s.at.y;
          s.root.position.copy(s.at);
          s.root.rotation.set(-dy * 0.03 * pointer.force + 0.06, (h[0] < 0 ? 0.2 : -0.2) + dx * 0.025 * pointer.force + s.out * 0.5 * (h[0] < 0 ? 1 : -1), Math.sin(time * 0.6 + i) * 0.02);
          s.root.scale.setScalar(1 + s.on * 0.09);
          s.rim.material.color.setRGB(0.62 - s.on * 0.45, 0.42 + s.on * 0.75, 0.13 + s.on * 0.47);
          const inward = h[0] < 0 ? 1 : -1;
          if (stage.narrow) s.plug.position.set(0, h[1] < 0 ? 1.34 : -1.34, -0.4);
          else s.plug.position.set(inward * 1.24, 0, -0.4);
          s.plug.rotation.z = stage.narrow ? Math.PI / 2 : 0;
          s.tick(time, s.on, delta);
        });
        for (const { s, lane, m } of cables) {
          const offset = (lane - (LANES - 1) / 2) * 0.135;
          const h = homes[s.index];
          const inward = h[0] < 0 ? 1 : -1;
          if (stage.narrow) {
            a.set(inward * -0.42 + offset * 0.8, h[1] < 0 ? -1.75 : 1.25, -0.4);
            b.set(s.at.x + offset, s.at.y + (h[1] < 0 ? 1.5 : -1.5), s.at.z - 0.4);
          } else {
            a.set(-inward * 0.95, Math.sign(h[1]) * 0.42 - 0.35 + offset, -0.35);
            b.set(s.at.x + inward * 1.42, s.at.y + offset, s.at.z - 0.4);
          }
          const p = m.geometry.attributes.position;
          const width = 0.042;
          for (let i = 0; i <= STEPS; i += 1) {
            const t = i / STEPS;
            const turn = ease(clamp01((t - 0.12 - lane * 0.035) / 0.6));
            const x = stage.narrow ? THREE.MathUtils.lerp(a.x, b.x, turn) : THREE.MathUtils.lerp(a.x, b.x, t);
            const y = stage.narrow ? THREE.MathUtils.lerp(a.y, b.y, t) : THREE.MathUtils.lerp(a.y, b.y, turn);
            const z = THREE.MathUtils.lerp(a.z, b.z, t);
            const slope = Math.abs(((clamp01((t - 0.12 - lane * 0.035) / 0.6) * 2 - 1) ** 2 - 1)) * (stage.narrow ? 0.4 : 0.9);
            if (stage.narrow) {
              p.setXYZ(i, x - width, y + slope * width, z);
              p.setXYZ(i + STEPS + 1, x + width, y - slope * width, z);
            } else {
              const tilt = Math.sign(b.y - a.y) * Math.sign(b.x - a.x) * slope * width;
              p.setXYZ(i, x - tilt, y + width, z);
              p.setXYZ(i + STEPS + 1, x + tilt, y - width, z);
            }
          }
          p.needsUpdate = true;
          const u = m.material.uniforms;
          u.uTime.value = time;
          u.uOn.value = s.on;
          u.uJoin.value = 1 - clamp01(s.out * 1.5 - 0.06) * 0.34;
        }
        main.root.position.set(0, 0.42 + Math.sin(time * 0.8) * 0.05, 0.2);
        const target = pointer.force > 0.3 ? looking.set(pointer.sx * 6, pointer.sy * 3.4, 3) : looking.copy(stations[active].at).setZ(1.5);
        main.update(time, delta, target, 0);
        halo.material.uniforms.uTime.value = time;
        dustMaterial.uniforms.uTime.value = time;
        dustMaterial.uniforms.uPx.value = stage.canvas.height * 1.8;
        const far = (stage.narrow ? 28.5 : Math.max(16.4, 27.5 / Math.max(stage.aspect, 0.9))) / zoom;
        camera.position.set((stage.progress - 0.5) * 3 + pointer.sx * 0.9, 0.7 + pointer.sy * 0.5, far);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        if (onAnchors) {
          onAnchors(stations.map((s) => {
            a.set(0, stage.narrow && homes[s.index][1] > 0 ? 1.66 : -1.62, 0).add(s.at).project(camera);
            return { x: ((a.x + 1) / 2) * canvas.clientWidth, y: ((1 - a.y) / 2) * canvas.clientHeight, on: s.on };
          }));
        }
      };
      return {
        update: run,
        settle() {
          for (let i = 0; i < 60; i += 1) run(3 + i / 200, 1 / 30);
        },
      };
    },
  });
  if (!api) return null;
  return { setProgress: api.setProgress, setCenter: api.setCenter, setFocus(index) { focus = index; }, destroy() { api.destroy(); releaseBots(3); } };
}
