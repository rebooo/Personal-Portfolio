import { COLUMNS as N, UNDERSIDE_DEPTH, VOXEL } from '../../../data/loadChunks';
import { CELL_SOLID, columnToLocal, mixColor, shuffled, type VineStrand, type Vec3 } from '../voxel';
import type { BiomeSpec, Ctx } from './ctx';

export const DIRT = [0x95634e, 0x845747];
const STONE_TOP = 0x756378;
const STONE_DEEP = 0x474565;
const ROCK_TIP = [0x394160, 0x423e58];
export const LAVA = [0xff6a1a, 0xffb02e];
const ORE_COAL = 0x2b2b2b;
const ORE_IRON = 0xc9a98a;
const ORE_COPPER = 0xb8693f;
const ORE_GOLD = 0xe6b422;
const ORES = new Set([ORE_COAL, ORE_IRON, ORE_COPPER, ORE_GOLD]);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Tapered, stepped floating-island underside that follows the footprint mask: depth grows with the distance from
 * the rim (≈1 voxel at the cliff foot, deepest inside), plus an off-centre rocky tip and a couple of secondary
 * spikes. Layered dirt → stone → dark rock. Returns the depth (voxels below k = 0) of every column (0 outside).
 */
export function buildUnderside(c: Ctx, depthScale = 1): number[][] {
  const { rng, noise, grid, shape } = c;
  const D = UNDERSIDE_DEPTH - 1;
  const scale = clamp(shape.maxDist / 5.2, 0.72, 1.12);
  // The deepest mask cell, nudged off-centre: the main tip.
  let best = { i: shape.cx, j: shape.cz, d: -1 };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (shape.dist[i + j * N] > best.d) best = { i, j, d: shape.dist[i + j * N] };
  const tipI = best.i + (rng() - 0.5) * 2.4;
  const tipJ = best.j + (rng() - 0.5) * 2.4;
  const tip = { i: tipI, j: tipJ, d: 3 + rng() * 2.5, r: 3.2 + rng() * 1.2 };
  const spikes = Array.from({ length: 2 }, () => {
    const cells = c.freeCells(3);
    const [si, sj] = cells.length ? cells[Math.floor(rng() * cells.length)] : [best.i, best.j];
    return { i: si, j: sj, d: 4 + rng() * 4, r: 1.8 + rng() * 1.4 };
  });

  const depth: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  let maxD = 1;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (!c.inside(i, j)) continue;
      const dn = clamp((shape.dist[i + j * N] - 1) / Math.max(1, shape.maxDist - 1), 0, 1);
      let d = 1 + D * scale * Math.pow(dn, 1.25) * 0.82 + (noise(i, j) - 0.5) * 3.2 * (0.25 + dn);
      d += tip.d * Math.pow(1 - clamp(Math.hypot(i - tip.i, j - tip.j) / tip.r, 0, 1), 1.25);
      for (const s of spikes) d = Math.max(d, 1 + s.d * Math.pow(1 - clamp(Math.hypot(i - s.i, j - s.j) / s.r, 0, 1), 1.25));
      depth[i][j] = clamp(Math.round(d * depthScale), 1, Math.round(UNDERSIDE_DEPTH * depthScale));
      maxD = Math.max(maxD, depth[i][j]);
    }
  }

  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const dep = depth[i][j];
      if (dep === 0) continue;
      const dirtLayers = 2 + (rng() < 0.4 ? 1 : 0);
      for (let l = 1; l <= dep; l++) {
        const fromBottom = dep - l;
        let col: number;
        if (l <= dirtLayers) col = c.pick(DIRT);
        else if (fromBottom < 2 && dep >= 5) col = c.pick(ROCK_TIP);
        else col = mixColor(STONE_TOP, STONE_DEEP, clamp((l - dirtLayers) / Math.max(1, maxD - dirtLayers), 0, 1));
        grid.set(i, -l, j, c.j(col, 0.05));
      }
    }
  }
  return depth;
}

const NEIGH4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Underside voxel with an exposed side or bottom face (the outer shell). */
function isShell(c: Ctx, i: number, k: number, j: number): boolean {
  const g = c.grid;
  if (g.kind(i, k, j) !== CELL_SOLID) return false;
  if (g.kind(i, k - 1, j) === 0) return true;
  for (const [di, dj] of NEIGH4) if (g.kind(i + di, k, j + dj) === 0) return true;
  return false;
}

/** Exposed ore on the outer shell only: coal specks, iron, copper and rare gold (~3.5 % of shell voxels). */
export function addOre(c: Ctx) {
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      for (let k = -1; k >= -UNDERSIDE_DEPTH; k--) {
        if (!isShell(c, i, k, j) || c.rng() > 0.035) continue;
        const r = c.rng();
        const ore = r < 0.45 ? ORE_COAL : r < 0.73 ? ORE_IRON : r < 0.93 ? ORE_COPPER : ORE_GOLD;
        c.grid.set(i, k, j, ore);
      }
    }
  }
}

/** Small emissive magma clusters in the underside shell (reuses the lava-pulse glow path). Returns drip tips. */
export function addMagma(c: Ctx, spec: BiomeSpec): Vec3[] {
  const tips: Vec3[] = [];
  const [lo, hi] = spec.magma;
  const count = lo + Math.floor(c.rng() * (hi - lo + 1));
  if (count === 0) return tips;
  const cand: [number, number, number][] = [];
  for (let i = 1; i < N - 1; i++) {
    for (let j = 1; j < N - 1; j++) {
      for (let k = -3; k >= -9; k--) {
        if (isShell(c, i, k, j) && !ORES.has(c.grid.color(i, k, j))) cand.push([i, k, j]);
      }
    }
  }
  const picks = shuffled(cand, c.rng);
  const used: [number, number, number][] = [];
  for (const [i, k, j] of picks) {
    if (used.length >= count) break;
    if (used.some(([a, b, d]) => Math.hypot(a - i, b - k, d - j) < 4)) continue;
    used.push([i, k, j]);
    const cells: [number, number, number][] = [[i, k, j]];
    const extra = 1 + Math.floor(c.rng() * 2);
    for (let n = 0; n < extra; n++) {
      const [bi, bk, bj] = cells[Math.floor(c.rng() * cells.length)];
      const dirs: [number, number, number][] = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 0, 1],
        [0, 0, -1],
        [0, -1, 0],
      ];
      const [di, dk, dj] = dirs[Math.floor(c.rng() * dirs.length)];
      if (isShell(c, bi + di, bk + dk, bj + dj)) cells.push([bi + di, bk + dk, bj + dj]);
    }
    for (const [a, b, d] of cells) {
      c.grid.set(a, b, d, c.pick(LAVA), { glow: true });
      if (c.grid.kind(a, b - 1, d) === 0) {
        const [x, z] = columnToLocal(a, d);
        tips.push([x, b * VOXEL, z]);
      }
    }
  }
  return tips;
}

/** 4–10 thin hanging strands (vines on grassy biomes, roots elsewhere) from voxels with nothing below them. */
export function addVines(c: Ctx, spec: BiomeSpec): VineStrand[] {
  const cand: [number, number, number][] = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      for (let k = -1; k >= -UNDERSIDE_DEPTH; k--) {
        if (c.grid.kind(i, k, j) === CELL_SOLID && c.grid.kind(i, k - 1, j) === 0) {
          cand.push([i, k, j]);
          break;
        }
      }
    }
  }
  const rim = (i: number, j: number) => c.rim(i, j) <= 2;
  // Rim columns first (strands there read best from the iso camera), then anything on the underside.
  const ordered = [
    ...shuffled(cand.filter(([i, , j]) => rim(i, j)), c.rng),
    ...shuffled(cand.filter(([i, , j]) => !rim(i, j)), c.rng),
  ];
  const count = 4 + Math.floor(c.rng() * 7);
  const greens = [0x3f7a2a, 0x2f5a2a];
  const roots = [0x5a3d27, 0x4a3322];
  const out: VineStrand[] = [];
  const taken: [number, number][] = [];
  for (const [i, k, j] of ordered) {
    if (out.length >= count) break;
    if (taken.some(([a, b]) => Math.max(Math.abs(a - i), Math.abs(b - j)) < 2)) continue;
    taken.push([i, j]);
    const [x, z] = columnToLocal(i, j);
    out.push({
      x: x + (c.rng() - 0.5) * 0.28,
      y: k * VOXEL,
      z: z + (c.rng() - 0.5) * 0.28,
      segs: 2 + Math.floor(c.rng() * 5),
      color: c.pick(spec.grassy ? greens : roots),
      phase: c.rng() * Math.PI * 2,
    });
  }
  return out;
}

/** Low points of the underside (debris gathers around them). */
export function underTips(depth: number[][]): Vec3[] {
  const out: { d: number; p: Vec3 }[] = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (depth[i][j] >= 6) {
        const [x, z] = columnToLocal(i, j);
        out.push({ d: depth[i][j], p: [x, -depth[i][j] * VOXEL, z] });
      }
    }
  }
  return out.sort((a, b) => b.d - a.d).slice(0, 10).map((o) => o.p);
}
