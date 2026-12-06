import { COLUMNS as N, VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type Vec3 } from '../voxel';
import { cellKey, type BiomeSpec, type Ctx } from './ctx';
import { DIRT } from './underside';
import { birch, oak } from './trees';

const TOPS = [0x5f8f3a, 0x6fa344, 0x679a3f];
const BED = 0x7a6a4a;
const WATER = 0x3d7fa6;
const WOOD = 0x8a6a42;
const WOOD_DARK = 0x6b4f30;
const FLOWERS = [0xe04a4a, 0xffd23f, 0xf4f4f4, 0x9a6bd1];

/** Pond cells (3 × 3 with a bitten corner) in the back-right quadrant; the bed is 1 voxel below the shore. */
const POND = new Set(['8,1', '9,1', '10,1', '8,2', '9,2', '10,2', '8,3', '9,3']);
const isPond = (i: number, j: number) => POND.has(cellKey(i, j));
const isShore = (i: number, j: number) => {
  if (isPond(i, j)) return false;
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if (isPond(i + di, j + dj)) return true;
  return false;
};
const SHORE_H = 4;
const FENCE_J = 8;

function plantTrees(c: Ctx): { crowns: Vec3[]; cells: [number, number][] } {
  const cells: [number, number][] = [];
  const crowns: Vec3[] = [];
  // The camera looks from +x/+z, so a tree near the viewer would hide the campfire and the pond behind it:
  // keep trees in the back half (or on the left / right rims, which are beside the focal points on screen).
  const viewOk = (i: number, j: number) => i + j <= 8 || i <= 1;
  const free = (i: number, j: number, gap: number) =>
    !c.blocked(i, j) && viewOk(i, j) && !cells.some(([a, b]) => Math.max(Math.abs(a - i), Math.abs(b - j)) < gap);
  const spot = (i0: number, i1: number, j0: number, j1: number, gap: number): [number, number] | null => {
    for (let t = 0; t < 80; t++) {
      const i = i0 + Math.floor(c.rng() * (i1 - i0 + 1));
      const j = j0 + Math.floor(c.rng() * (j1 - j0 + 1));
      if (free(i, j, gap)) return [i, j];
    }
    return null;
  };
  const add = (s: [number, number] | null, make: (i: number, j: number) => Vec3) => {
    if (!s) return;
    cells.push(s);
    crowns.push(make(s[0], s[1]));
  };
  // Tall, broad oaks at the back (they never hide what is in front); smaller ones towards the viewer.
  for (let n = 0; n < 2; n++) add(spot(2, 4, 1, 4, 4), (i, j) => oak(c, i, j, 4 + (c.rng() < 0.5 ? 1 : 0), 2));
  add(spot(1, 1, 6, 10, 3), (i, j) => oak(c, i, j, 2 + (c.rng() < 0.5 ? 1 : 0), c.rng() < 0.5 ? 1 : 2));
  add(spot(1, 4, 5, 7, 3), (i, j) => oak(c, i, j, 3, 2));
  for (let n = 0; n < 2; n++) add(spot(4, 7, 0, 4, 3), (i, j) => birch(c, i, j));
  return { crowns, cells };
}

function flowerPatches(c: Ctx, avoid: [number, number][]): Vec3[] {
  const centres: Vec3[] = [];
  const okCell = (i: number, j: number) =>
    i >= 1 && i < N - 1 && j >= 1 && j < N - 1 && !c.blocked(i, j) && !isPond(i, j) && !isShore(i, j) && !avoid.some(([a, b]) => a === i && b === j);
  const seeds: [number, number][] = [];
  for (let t = 0; t < 160 && seeds.length < 4; t++) {
    const i = 1 + Math.floor(c.rng() * (N - 2));
    const j = 1 + Math.floor(c.rng() * (N - 2));
    if (!okCell(i, j) || seeds.some(([a, b]) => Math.hypot(a - i, b - j) < 4)) continue;
    seeds.push([i, j]);
  }
  for (const [si, sj] of seeds) {
    const [px, pz] = columnToLocal(si, sj);
    centres.push([px, c.H[si][sj] * VOXEL, pz]);
    const count = 9 + Math.floor(c.rng() * 6);
    for (let n = 0; n < count; n++) {
      const i = Math.round(si + (c.rng() - 0.5) * 3.6);
      const j = Math.round(sj + (c.rng() - 0.5) * 3.6);
      if (!okCell(i, j)) continue;
      const [x, z] = columnToLocal(i, j);
      const s = 0.15 + c.rng() * 0.05;
      c.box([x + (c.rng() - 0.5) * 0.36, c.H[i][j] * VOXEL + s / 2, z + (c.rng() - 0.5) * 0.36], s, c.pick(FLOWERS), c.rng() * 1.5);
    }
  }
  return centres;
}

function fenceAndSign(c: Ctx) {
  const i0 = 7;
  const i1 = 10;
  for (let i = i0; i <= i1; i++) {
    const [x, z] = columnToLocal(i, FENCE_J);
    const y = c.H[i][FENCE_J] * VOXEL;
    c.box([x, y + 0.27, z], [0.1, 0.54, 0.1], WOOD_DARK);
    if (i < i1) {
      for (const ry of [0.2, 0.42]) c.box([x + VOXEL / 2, y + ry, z], [VOXEL - 0.1, 0.06, 0.05], WOOD);
    }
  }
  // Signpost beside the landing path.
  const [sx, sz] = columnToLocal(8, 10);
  const sy = c.H[8][10] * VOXEL;
  c.box([sx, sy + 0.45, sz], [0.1, 0.9, 0.1], WOOD_DARK);
  c.box([sx + 0.06, sy + 0.78, sz], [0.46, 0.15, 0.05], WOOD, 0.3);
  c.box([sx - 0.04, sy + 0.55, sz], [0.4, 0.13, 0.05], WOOD_DARK, -0.25);
  c.reserveRect(i0, i1, FENCE_J, FENCE_J);
  c.reserve(8, 10);
}

export const plains: BiomeSpec = {
  anchor: [3, 8],
  keepOut: 1,
  clearingH: 3,
  grassy: true,
  magma: [0, 0],
  height: (c, i, j) => {
    const n = c.noise(i, j);
    return 3 + (n > 0.58 ? 1 : 0) + (n > 0.86 ? 1 : 0);
  },
  shape: (c) => {
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        if (isPond(i, j)) c.H[i][j] = SHORE_H - 1;
        else if (isShore(i, j)) c.H[i][j] = SHORE_H;
      }
    }
    c.flat(7, 10, FENCE_J, FENCE_J, 3);
    c.flat(8, 8, 10, 10, 3);
  },
  top: (c, i, j) => (isPond(i, j) ? BED : c.pick(TOPS)),
  body: (c) => c.pick(DIRT),
  decorate: (c) => {
    // Pond: translucent water voxels fill the hollow up to just below the shore.
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        if (isPond(i, j)) c.put(i, SHORE_H - 1, j, WATER, { water: true });
        if (isPond(i, j) || isShore(i, j)) c.reserve(i, j);
      }
    }
    fenceAndSign(c);
    const { crowns, cells } = plantTrees(c);
    const butterflies = flowerPatches(c, cells);
    c.features.push({ kind: 'critters', butterflies, fireflies: crowns });
  },
};
