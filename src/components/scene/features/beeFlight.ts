import { Euler, Matrix4, type Vector3 } from 'three';
import { COLUMNS, LANDING_Y, VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type ChunkData, type DecorBox, type Vec3 } from '../voxel';

export const BEE_SCALE = 0.037;
// Wing hinge distance plus farthest wing corner bounds every flap, pitch and turn.
// The crown and body fit inside the same sphere.
export const BEE_RADIUS = BEE_SCALE * (Math.hypot(2, 3, 1) + Math.hypot(6.2, 0.275, 1));
const CLEARANCE = BEE_RADIUS + 0.06;
const RX = 0.62, RZ = 0.46, WANDER = 0.085;
const STEPS = 24;
const STEP = 2 * Math.PI / STEPS;

interface Roof { x: number; z: number; hx: number; hz: number; top: number }

/** Island-local footprints. Treat even overhangs as solid all the way down. */
function roofs(data: ChunkData) {
  const out: Roof[] = [];
  function add(x: number, z: number, hx: number, hz: number, top: number) {
    out.push({ x, z, hx, hz, top });
  }
  for (let i = 0; i < COLUMNS; i++) for (let j = 0; j < COLUMNS; j++) {
    const [x, z] = columnToLocal(i, j);
    add(x, z, VOXEL / 2, VOXEL / 2, data.grid.top(i, j) * VOXEL);
  }
  const rotation = new Matrix4();
  const angles = new Euler();
  function box({ p, s, rotX, rotY, rotZ }: DecorBox, sway = 0) {
    // Same X, Z, Y order as mesher.appendBoxes. Absolute rows give the rotated half-extents.
    const m = rotation.makeRotationFromEuler(angles.set(rotX ?? 0, rotY ?? 0, rotZ ?? 0, 'YZX')).elements;
    const half = (i: number) => (Math.abs(m[i]) * s[0] + Math.abs(m[i + 4]) * s[1] + Math.abs(m[i + 8]) * s[2]) / 2;
    add(p[0], p[2], half(0) + sway, half(2) + sway * 0.35, p[1] + half(1));
  }
  for (const b of data.decor) box(b);
  for (const b of data.glowDecor) box(b);
  // Maximum lean in both the merged land shader and Weatherwork.
  data.flora.forEach((b, i) => box(b, 1.38 * Math.abs(data.floraSway[i][0])));
  for (const v of data.vines) add(v.x, v.z, 0.12 + v.segs * 0.016, 0.1 + v.segs * 0.011, v.y);
  for (const l of data.landings) add(l.x, l.z, 1, 1, LANDING_Y + 1);
  // Moving or separately rendered props on the two garden biomes.
  for (const f of data.features) {
    if (!('pos' in f)) continue;
    const [x, y, z] = f.pos;
    switch (f.kind) {
      case 'mill': add(x, z, 1.62, 0.35, y + 1.62); break;
      case 'floatingBook': add(x, z, 0.3, 0.3, y + 0.3); break;
      case 'lantern': add(x, z, 0.12, 0.12, y + 1.24); break;
      case 'campfire': add(x, z, 0.3, 0.3, y + 0.55); break;
      case 'spillway': add(x, z, 0.45, 0.22, y + 0.05); break;
    }
  }
  return out;
}

interface Flight { patch: Vec3; heights: number[] }

export function planFlight(data: ChunkData, patches: Vec3[]): Flight {
  const obstacles = roofs(data);
  // From an arc midpoint the ellipse travels at most RX * half the angular step.
  // Include the entire slow radial drift so there are no unchecked gaps between samples.
  const pad = CLEARANCE + WANDER + RX * STEP / 2;
  let best = Infinity;
  let flight: Flight | undefined;
  // Also try looping beside each patch, with the flower at the edge of the circuit.
  const offsets = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.45], [0, -0.45]];
  for (const [x0, py, z0] of patches) for (const [ox, oz] of offsets) {
    const px = x0 + ox, pz = z0 + oz;
    const floors = Array.from({ length: STEPS }, (_, i) => {
      const a = (i + 0.5) * STEP;
      const x = px + RX * Math.cos(a), z = pz + RZ * Math.sin(a);
      let top = py;
      for (const o of obstacles) {
        if (o.top <= top) continue;
        const dx = Math.max(0, Math.abs(o.x - x) - o.hx);
        const dz = Math.max(0, Math.abs(o.z - z) - o.hz);
        if (dx * dx + dz * dz <= pad * pad) top = o.top;
      }
      return top + CLEARANCE;
    });
    // Prefer low, open flower patches. Avoid climbing a tree just to reach a blossom.
    const cost = Math.max(...floors) + floors.reduce((a, b) => a + b, 0) / STEPS - 2 * py + 0.4 * Math.hypot(ox, oz);
    if (cost >= best) continue;
    best = cost;
    // Each cubic control affects four arcs. Raising it above all four floors makes
    // every convex blend safe, including the wrap from the final arc to the first.
    const heights = floors.map((_, i) => Math.max(...[0, 1, 2, 3].map(k => floors[(i + STEPS - k) % STEPS])));
    // Start climbing early on steep approaches. Only raise controls, never cut a corner.
    for (let i = 0; i < STEPS; i++) for (let j = 0; j < STEPS; j++) {
      const d = Math.abs(i - j);
      heights[i] = Math.max(heights[i], heights[j] - 0.15 * Math.min(d, STEPS - d));
    }
    flight = { patch: [px, py, pz], heights };
  }
  return flight!;
}

export function flyBee({ patch, heights }: Flight, time: number, motion: number, position: Vector3) {
  const t = time + patch[0];
  const a = t * 0.86 + 0.38 * Math.sin(t * 1.72);
  const step = a / STEP;
  const i = Math.floor(step), u = step - i, v = 1 - u;
  const h = (k: number) => heights[((i + k) % STEPS + STEPS) % STEPS];
  const floor = (v ** 3 * h(0) + (4 - 6 * u * u + 3 * u ** 3) * h(1)
    + (4 - 6 * v * v + 3 * v ** 3) * h(2) + u ** 3 * h(3)) / 6;
  const drift = WANDER * Math.sin(0.71 * t);
  const lift = 0.17 * (1 + Math.cos(2 * a)) + 0.05 * (1 + Math.sin(5 * t));
  position.set(patch[0] + (RX + drift) * Math.cos(a), floor + motion * lift, patch[2] + (RZ + drift) * Math.sin(a));
  return a;
}
