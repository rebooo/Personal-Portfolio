import { COLUMNS as N, VOXEL, chunks } from '../../data/loadChunks';
import { chunkLayout } from './layout';
import { CELL_GLOW, CELL_SOLID, KMAX, KMIN, type VoxelGrid } from './voxel';

/**
 * Line-of-sight tests for the follow camera, run against the islands' DATA (voxel grids + decoration boxes) instead of
 * the rendered meshes, so a test is a few hundred array reads. Rays are cast from a point towards the camera along the
 * (orthographic) view direction; anything solid in between hides the point. Water, flowers, pebbles and thin rails or posts
 * never count as cover. Islands are taken at rest (no bob / hover lift; both are a fraction of a voxel).
 */

/** Decorations whose largest side is at most this (flowers, pebbles) never hide the character… */
const MIN_COVER = 0.15;
/** …nor do sticks: rails, posts, poles and logs (second-largest side at most this). */
const MIN_WIDTH = 0.12;

interface Occluder {
  ox: number;
  oy: number;
  oz: number;
  grid: VoxelGrid;
  /** Chunk-local AABBs of the decorations that can hide something: minX, minY, minZ, maxX, maxY, maxZ per box. */
  boxes: Float32Array;
  /** World AABB of the whole chunk (quick reject). */
  min: [number, number, number];
  max: [number, number, number];
}

let cache: Occluder[] | null = null;

function occluders(): Occluder[] {
  if (cache) return cache;
  cache = chunks
    .filter((c) => !c.model)
    .map((c) => {
      const l = chunkLayout(c);
      const [ox, oy, oz] = l.origin;
      const list: number[] = [];
      for (const b of [...l.data.decor, ...l.data.glowDecor]) {
        const [, mid, big] = [...b.s].sort((p, q) => p - q);
        if (big <= MIN_COVER || mid <= MIN_WIDTH) continue;
        let hx: number;
        let hy = b.s[1] / 2;
        let hz: number;
        if (b.rotX || b.rotZ) {
          // Tilted boxes: the bounding cube of their bounding sphere (conservative, and rare).
          hx = hy = hz = Math.hypot(b.s[0], b.s[1], b.s[2]) / 2;
        } else {
          const cy = Math.abs(Math.cos(b.rotY ?? 0));
          const sy = Math.abs(Math.sin(b.rotY ?? 0));
          hx = (cy * b.s[0] + sy * b.s[2]) / 2;
          hz = (sy * b.s[0] + cy * b.s[2]) / 2;
        }
        list.push(b.p[0] - hx, b.p[1] - hy, b.p[2] - hz, b.p[0] + hx, b.p[1] + hy, b.p[2] + hz);
      }
      const half = (N / 2) * VOXEL;
      return {
        ox,
        oy,
        oz,
        grid: l.data.grid,
        boxes: new Float32Array(list),
        min: [ox - half, oy + KMIN * VOXEL, oz - half],
        max: [ox + half, oy + (KMAX + 1) * VOXEL, oz + half],
      };
    });
  return cache;
}

/** Entry / exit parameters of the ray o + t·d through an AABB (t1 < t0 → miss). */
function slab(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
): [number, number] {
  let t0 = -Infinity;
  let t1 = Infinity;
  const axis = (o: number, d: number, lo: number, hi: number) => {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) t1 = -Infinity;
      return;
    }
    let a = (lo - o) / d;
    let b = (hi - o) / d;
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
  };
  axis(ox, dx, x0, x1);
  axis(oy, dy, y0, y1);
  axis(oz, dz, z0, z1);
  return [t0, t1];
}

/** Ignore anything within this distance (world units) of the sample itself. */
const SELF = 0.04;

/** True when something solid lies on the ray from (px, py, pz) along the unit direction (dx, dy, dz). */
function blocked(px: number, py: number, pz: number, dx: number, dy: number, dz: number): boolean {
  for (const o of occluders()) {
    const [w0, w1] = slab(px, py, pz, dx, dy, dz, ...o.min, ...o.max);
    if (w1 < Math.max(w0, SELF)) continue;
    const lx = px - o.ox;
    const ly = py - o.oy;
    const lz = pz - o.oz;

    const b = o.boxes;
    for (let n = 0; n < b.length; n += 6) {
      const [t0, t1] = slab(lx, ly, lz, dx, dy, dz, b[n], b[n + 1], b[n + 2], b[n + 3], b[n + 4], b[n + 5]);
      if (t1 >= Math.max(t0, SELF)) return true;
    }

    // Voxel march (Amanatides–Woo) in grid units: cell (i, k, j) spans [i, i+1] × [k, k+1] × [j, j+1].
    const gx = lx / VOXEL + N / 2;
    const gy = ly / VOXEL;
    const gz = lz / VOXEL + N / 2;
    const [g0, g1] = slab(gx, gy, gz, dx, dy, dz, 0, KMIN, 0, N, KMAX + 1, N);
    const start = Math.max(g0, SELF / VOXEL);
    if (g1 <= start) continue;
    const sx = gx + dx * (start + 1e-4);
    const sy = gy + dy * (start + 1e-4);
    const sz = gz + dz * (start + 1e-4);
    let i = Math.floor(sx);
    let k = Math.floor(sy);
    let j = Math.floor(sz);
    const stepI = dx > 0 ? 1 : -1;
    const stepK = dy > 0 ? 1 : -1;
    const stepJ = dz > 0 ? 1 : -1;
    const inv = (d: number) => (Math.abs(d) < 1e-9 ? Infinity : Math.abs(1 / d));
    const dI = inv(dx);
    const dK = inv(dy);
    const dJ = inv(dz);
    let tI = start + (Math.abs(dx) < 1e-9 ? Infinity : ((dx > 0 ? i + 1 - sx : sx - i) * dI));
    let tK = start + (Math.abs(dy) < 1e-9 ? Infinity : ((dy > 0 ? k + 1 - sy : sy - k) * dK));
    let tJ = start + (Math.abs(dz) < 1e-9 ? Infinity : ((dz > 0 ? j + 1 - sz : sz - j) * dJ));
    for (let guard = 0; guard < 256; guard++) {
      const c = o.grid.kind(i, k, j);
      if (c === CELL_SOLID || c === CELL_GLOW) return true;
      const t = Math.min(tI, tK, tJ);
      if (t > g1) break;
      if (t === tI) {
        i += stepI;
        tI += dI;
      } else if (t === tK) {
        k += stepK;
        tK += dK;
      } else {
        j += stepJ;
        tJ += dJ;
      }
    }
  }
  return false;
}

/**
 * Sample points on the character: height above his feet, sideways offset along the screen's right (so the edges of
 * his head and body count too), and how much each counts towards "visible". The weights add up to 1.
 */
const SAMPLES: [number, number, number][] = [
  [0.54, 0, 0.2],
  [0.54, 0.08, 0.1],
  [0.54, -0.08, 0.1],
  [0.33, 0, 0.16],
  [0.33, 0.09, 0.1],
  [0.33, -0.09, 0.1],
  [0.14, 0.04, 0.12],
  [0.14, -0.04, 0.12],
];

/**
 * 0..1: how much of a character standing with his feet at (x, y, z) a camera looking along `-dir` can see
 * (`dir` = unit vector from the scene towards the camera). 1 = fully in view.
 */
export function characterVisibility(x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
  // Screen right on the ground plane (perpendicular to the view direction).
  const len = Math.hypot(dx, dz) || 1;
  const rx = dz / len;
  const rz = -dx / len;
  let seen = 0;
  for (const [h, side, w] of SAMPLES) if (!blocked(x + rx * side, y + h, z + rz * side, dx, dy, dz)) seen += w;
  return seen;
}
