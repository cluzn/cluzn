// Builds public/assets/brain.bin, the point cloud used by src/scenes/mind.js.
// Only needed when you want a different brain: node scripts/bake-brain.mjs
import { writeFileSync } from 'node:fs';

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ellipsoids that form each part: centre, radii. The front of the brain faces -x.
const PARTS = [
  { name: 'frontal', drift: [-0.62, 0.16, 0], balls: [[-0.74, 0.10, 0.36, 0.78, 0.62, 0.40]] },
  { name: 'crown', drift: [0.06, 0.50, 0], balls: [[0.10, 0.34, 0.37, 1.02, 0.62, 0.42]] },
  { name: 'back', drift: [0.66, 0.12, 0], balls: [[0.86, 0.06, 0.34, 0.62, 0.58, 0.38]] },
  { name: 'side', drift: [-0.12, -0.24, 0.5], balls: [[-0.12, -0.36, 0.58, 0.80, 0.29, 0.28], [0.42, -0.22, 0.58, 0.56, 0.30, 0.27]] },
  { name: 'cerebellum', drift: [0.58, -0.34, 0], balls: [[0.86, -0.60, 0.26, 0.47, 0.29, 0.36]] },
  { name: 'stem', drift: [0.12, -0.42, 0], balls: [[0.40, -0.86, 0.0, 0.16, 0.44, 0.16]] },
];

const ball = (b, x, y, z) => {
  const k = Math.hypot((x - b[0]) / b[3], (y - b[1]) / b[4], (z - b[2]) / b[5]);
  return (k - 1) * Math.min(b[3], b[4], b[5]);
};
const partField = (part, x, y, z) => Math.min(...part.balls.map((b) => ball(b, x, y, Math.abs(z))));

/** One smooth skin over the four lobes, so together they read as a single brain. */
const lobes = PARTS.slice(0, 4).flatMap((part) => part.balls);
const skin = (x, y, z) => -Math.log(lobes.reduce((sum, b) => sum + Math.exp(-9 * ball(b, x, y, Math.abs(z))), 0)) / 9;
function ontoSkin(x, y, z) {
  const h = 0.004;
  for (let i = 0; i < 7; i += 1) {
    const d = skin(x, y, z);
    const g = [skin(x + h, y, z) - d, skin(x, y + h, z) - d, skin(x, y, z + h) - d];
    const l = Math.hypot(...g) || 1;
    x -= (g[0] / l) * d * 0.8;
    y -= (g[1] / l) * d * 0.8;
    z -= (g[2] / l) * d * 0.8;
  }
  return [x, y, z];
}

/** Folds of the surface: winding valleys like real sulci, finer and straighter on the cerebellum. */
function fold(part, x, y, z) {
  if (part.name === 'cerebellum') return Math.abs(Math.sin(y * 34 + Math.sin(x * 5) * 1.2));
  if (part.name === 'stem') return Math.abs(Math.sin(Math.atan2(z, x - 0.36) * 4));
  const a = Math.sin(x * 5.3 + Math.sin(y * 4.1 + z * 2.0) * 1.7) + Math.sin(y * 6.1 + Math.sin(x * 3.7 - z * 3.1) * 1.9) + Math.sin(z * 6.7 + x * 2.3);
  return Math.abs(Math.sin(a * 1.75));
}

function buildBrain(random) {
  const nodes = [];
  const dust = [];
  PARTS.forEach((part, index) => {
    const share = { frontal: 1, crown: 1.05, back: 0.75, side: 0.95, cerebellum: 0.6, stem: 0.22 }[part.name];
    const try_ = (count, list, spacing) => {
      let kept = 0;
      for (let guard = 0; guard < count * 90 && kept < count; guard += 1) {
        const b = part.balls[Math.floor(random() * part.balls.length)];
        const u = random() * 2 - 1;
        const a = random() * Math.PI * 2;
        const r = Math.sqrt(1 - u * u);
        let [x, y, z] = [b[0] + b[3] * r * Math.cos(a), b[1] + b[4] * u, b[2] + b[5] * r * Math.sin(a)];
        if (index < 4) {
          [x, y, z] = ontoSkin(x, y, z);
          // Each spot of the skin belongs to the lobe that is closest.
          const own = partField(part, x, y, z);
          if (PARTS.slice(0, 4).some((o) => o !== part && partField(o, x, y, z) < own)) continue;
        } else if (skin(x, y, z) < 0.01) continue;
        if (part.name !== 'stem' && z < 0.035) continue;
        const f = fold(part, x, y, z);
        if (list === dust ? random() > 0.045 + (1 - f) ** 9 * 1.7 : random() > 0.16 + (1 - f) ** 3 * 1.4) continue;
        if (part.name !== 'stem' && random() < 0.5) z = -z;
        const sink = 1 - 0.05 * (1 - f);
        x = b[0] + (x - b[0]) * sink;
        y = b[1] + (y - b[1]) * sink;
        if (spacing && list.some((n) => n.part === index && (n.x - x) ** 2 + (n.y - y) ** 2 + (n.z - z) ** 2 < spacing * spacing)) continue;
        list.push({ x, y, z, part: index, fold: f });
        kept += 1;
      }
    };
    try_(Math.round(400 * share), nodes, part.name === 'cerebellum' ? 0.05 : 0.07);
    try_(Math.round(7200 * share), dust, 0);
  });
  const edges = [];
  const seen = new Set();
  nodes.forEach((n, i) => {
    // The four closest neighbours on the same lobe and the same half.
    const best = [];
    nodes.forEach((m, j) => {
      if (m.part !== n.part || i === j || m.z * n.z < 0) return;
      const d = (m.x - n.x) ** 2 + (m.y - n.y) ** 2 + (m.z - n.z) ** 2;
      if (d > 0.07 || (best.length === 4 && d >= best[3][0])) return;
      best.push([d, j]);
      best.sort((p, q) => p[0] - q[0]);
      best.length = Math.min(best.length, 4);
    });
    for (const [, j] of best) {
      const key = i < j ? i * 1e5 + j : j * 1e5 + i;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([n, nodes[j]]);
    }
  });
  return { nodes, dust, edges };
}

const { nodes, dust, edges } = buildBrain(seeded(5));
const points = [...nodes, ...dust];
const where = new Map(nodes.map((n, i) => [n, i]));
// Header: node count, point count, edge count. Then 8 bytes per point (x, y, z, part, fold) and 4 per edge.
const buffer = new ArrayBuffer(12 + points.length * 8 + edges.length * 4);
new Uint32Array(buffer, 0, 3).set([nodes.length, points.length, edges.length]);
const view = new DataView(buffer);
points.forEach((p, i) => {
  const at = 12 + i * 8;
  [p.x, p.y, p.z].forEach((v, k) => view.setInt16(at + k * 2, Math.round((v / 2) * 32767), true));
  view.setUint8(at + 6, p.part);
  view.setUint8(at + 7, Math.round(p.fold * 255));
});
edges.forEach(([m, n], i) => {
  view.setUint16(12 + points.length * 8 + i * 4, where.get(m), true);
  view.setUint16(14 + points.length * 8 + i * 4, where.get(n), true);
});
writeFileSync(new URL('../public/assets/brain.bin', import.meta.url), new Uint8Array(buffer));
console.log(`${nodes.length} nodes, ${dust.length} dust, ${edges.length} edges, ${Math.round(buffer.byteLength / 1024)} KB`);
