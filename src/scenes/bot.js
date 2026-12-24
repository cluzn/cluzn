// The Cluzn agent: a six-sided gold head, a dark visor with two green eyes and an emerald headset.
import * as THREE from 'three';
import { COLOUR, GLOW } from './stage.js';

function hexShape(radius, corner, squash = 1) {
  const points = Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return new THREE.Vector2(Math.cos(a) * radius, Math.sin(a) * radius * squash);
  });
  const shape = new THREE.Shape();
  points.forEach((p, i) => {
    const before = points[(i + 5) % 6].clone().sub(p).setLength(corner).add(p);
    const after = points[(i + 1) % 6].clone().sub(p).setLength(corner).add(p);
    if (i === 0) shape.moveTo(before.x, before.y);
    else shape.lineTo(before.x, before.y);
    shape.quadraticCurveTo(p.x, p.y, after.x, after.y);
  });
  shape.closePath();
  return shape;
}

const block = (shape, depth, bevel) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
};

let parts = null;
let users = 0;

function shared() {
  if (parts) return parts;
  const shell = new THREE.MeshPhysicalMaterial({ color: 0xf5ac2a, roughness: 0.3, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.18, sheen: 0.4, sheenColor: new THREE.Color(COLOUR.gold300) });
  const trim = new THREE.MeshPhysicalMaterial({ color: 0x0fae66, roughness: 0.24, metalness: 0.2, clearcoat: 1 });
  const visor = new THREE.MeshPhysicalMaterial({ color: 0x020806, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 });
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6dffb4).multiplyScalar(1.9) });
  const gem = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3dffa0).multiplyScalar(1.5) });
  const jet = new THREE.ShaderMaterial({
    ...GLOW,
    side: THREE.DoubleSide,
    vertexShader: 'varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vY; void main() { gl_FragColor = vec4(vec3(0.16, 0.95, 0.52) * pow(clamp(vY, 0.0, 1.0), 2.2) * 0.55, 1.0); }',
  });
  parts = {
    shell, trim, visor, light, gem, jet,
    head: block(hexShape(0.5, 0.17, 0.84), 0.4, 0.13),
    face: block(hexShape(0.4, 0.14, 0.7), 0.05, 0.04),
    eye: new THREE.CapsuleGeometry(0.043, 0.085, 6, 14),
    ear: new THREE.CylinderGeometry(0.17, 0.17, 0.11, 32).rotateZ(Math.PI / 2),
    earRing: new THREE.TorusGeometry(0.115, 0.022, 10, 32).rotateY(Math.PI / 2),
    band: new THREE.TorusGeometry(0.66, 0.036, 10, 48, Math.PI),
    mast: new THREE.CylinderGeometry(0.014, 0.014, 0.2, 8),
    tip: new THREE.OctahedronGeometry(0.06),
    neck: new THREE.ConeGeometry(0.15, 0.2, 6).rotateX(Math.PI),
    cone: new THREE.ConeGeometry(0.22, 0.75, 24, 1, true),
    body: new THREE.LatheGeometry([[0, -0.72], [0.1, -0.68], [0.25, -0.45], [0.36, -0.12], [0.37, 0.08], [0.29, 0.25], [0.12, 0.33], [0, 0.34]].map(([x, y]) => new THREE.Vector2(x, y)), 40),
    arm: new THREE.CapsuleGeometry(0.075, 0.3, 8, 16),
    plate: block(hexShape(0.12, 0.03), 0.02, 0.012),
  };
  return parts;
}

/** @param {{ body?: boolean, scale?: number }} options */
export function createBot({ body = false, scale = 1 } = {}) {
  const p = shared();
  users += 1;
  const root = new THREE.Group();
  const lean = new THREE.Group();
  const head = new THREE.Group();
  root.scale.setScalar(scale);
  root.add(lean);
  lean.add(head);
  const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  add(head, p.head, p.shell);
  add(head, p.face, p.visor, 0, 0, 0.32);
  const eyes = [-0.13, 0.13].map((x) => add(head, p.eye, p.light, x, 0.01, 0.392));
  for (const x of [-0.66, 0.66]) {
    add(head, p.ear, p.trim, x, 0, 0);
    add(head, p.earRing, p.gem, x + Math.sign(x) * 0.05, 0, 0);
  }
  add(head, p.band, p.trim, 0, 0, 0);
  add(head, p.mast, p.trim, 0, 0.78, 0);
  const tip = add(head, p.tip, p.gem, 0, 0.93, 0);
  let arms = [];
  if (body) {
    add(lean, p.body, p.shell, 0, -0.98, 0);
    add(lean, p.plate, p.light, 0, -0.9, 0.37);
    arms = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.43, -0.82, 0);
      add(pivot, p.arm, p.shell, 0, -0.2, 0);
      lean.add(pivot);
      return pivot;
    });
    add(lean, p.cone, p.jet, 0, -2.02, 0);
  } else {
    add(lean, p.neck, p.shell, 0, -0.62, 0);
    add(lean, p.cone, p.jet, 0, -1.02, 0);
  }
  const phase = Math.random() * 20;
  return {
    root,
    /** Turns towards a world point, blinks and hovers. */
    update(time, delta, look = null, busy = 0) {
      const t = time + phase;
      lean.position.y = Math.sin(t * 1.7) * 0.05;
      lean.rotation.z = Math.sin(t * 1.1) * 0.05 + busy * Math.sin(t * 5) * 0.03;
      const aim = { x: Math.sin(t * 0.6) * 0.18, y: Math.sin(t * 0.43) * 0.1 };
      if (look) {
        const d = look.clone().sub(root.position);
        aim.x = Math.max(-0.9, Math.min(0.9, Math.atan2(d.x, Math.abs(d.z) + 2.5)));
        aim.y = Math.max(-0.5, Math.min(0.5, -Math.atan2(d.y, 4.5)));
      }
      const k = Math.min(delta * 5, 1);
      head.rotation.y += (aim.x - head.rotation.y) * k;
      head.rotation.x += (aim.y - head.rotation.x) * k;
      const blink = Math.abs(((t * 0.31) % 1) - 0.5) < 0.012 ? 0.12 : 1;
      for (const eye of eyes) eye.scale.y = blink;
      tip.rotation.y = t * 2;
      arms.forEach((arm, i) => { arm.rotation.z = (i ? 1 : -1) * (-0.35 - 0.12 * Math.sin(t * 1.9 + i)); });
    },
  };
}

/** Call once for every bot of a destroyed scene. */
export function releaseBots(count) {
  users -= count;
  if (users <= 0) parts = null;
}
