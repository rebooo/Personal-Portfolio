import { VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type Vec3 } from '../voxel';
import type { Ctx } from './ctx';

const LEAF = [0x368553, 0x51a451, 0x82bd49, 0x439748];
const BIRCH_LEAF = [0x95ca4e, 0xb8d952, 0x83c757];

/** Local position just above the canopy of a tree whose top layer is `topK` (voxel layer index). */
function crown(ti: number, tj: number, topK: number): Vec3 {
  const [x, z] = columnToLocal(ti, tj);
  return [x, (topK + 1) * VOXEL + 0.05, z];
}

/** Square leaf layer of half-size `r` at layer `k` (optionally dropping corners / random cells). */
function leafLayer(c: Ctx, ti: number, tj: number, k: number, r: number, palette: readonly number[], cornerDrop: number, drop = 0) {
  for (let di = -r; di <= r; di++) {
    for (let dj = -r; dj <= r; dj++) {
      const corner = Math.abs(di) === r && Math.abs(dj) === r && r > 0;
      if (corner && c.rng() < cornerDrop) continue;
      if (!corner && (di !== 0 || dj !== 0) && c.rng() < drop) continue;
      c.grid.setIfEmpty(ti + di, k, tj + dj, c.j(c.pick(palette), 0.07));
    }
  }
}

/**
 * Leafy tree with a 2–5 voxel trunk and a canopy that grows with the trunk: small (r = 1) or broad (r = 2,
 * four layers). Returns the point just above its crown.
 */
export function oak(c: Ctx, ti: number, tj: number, trunk: number, r: 1 | 2): Vec3 {
  const h = c.H[ti][tj];
  for (let k = 0; k < trunk; k++) c.grid.set(ti, h + k, tj, c.j(0x6b4a2f, 0.06));
  const base = h + trunk;
  c.reserve(ti, tj);
  if (r === 1) {
    leafLayer(c, ti, tj, base, 1, LEAF, 0.4);
    leafLayer(c, ti, tj, base + 1, 1, LEAF, 1);
    if (c.rng() < 0.6) c.grid.setIfEmpty(ti, base + 2, tj, c.j(LEAF[2], 0.06));
    return crown(ti, tj, c.grid.top(ti, tj) - 1);
  }
  leafLayer(c, ti, tj, base, 2, LEAF, 1, 0.15);
  leafLayer(c, ti, tj, base + 1, 2, LEAF, 1, 0.22);
  leafLayer(c, ti, tj, base + 2, 1, LEAF, 0.2);
  leafLayer(c, ti, tj, base + 3, 1, LEAF, 1);
  if (c.rng() < 0.5) c.grid.setIfEmpty(ti, base + 4, tj, c.j(LEAF[2], 0.06));
  return crown(ti, tj, c.grid.top(ti, tj) - 1);
}

/** Slim birch: pale trunk with dark flecks, light-green crown. */
export function birch(c: Ctx, ti: number, tj: number): Vec3 {
  const h = c.H[ti][tj];
  const trunk = 3 + (c.rng() < 0.5 ? 1 : 0);
  for (let k = 0; k < trunk; k++) {
    c.grid.set(ti, h + k, tj, k % 3 === 1 ? 0x6a665c : c.j(0xd9d4c7, 0.03));
  }
  const base = h + trunk;
  c.reserve(ti, tj);
  leafLayer(c, ti, tj, base, 1, BIRCH_LEAF, 0.35);
  leafLayer(c, ti, tj, base + 1, 1, BIRCH_LEAF, 1);
  c.grid.setIfEmpty(ti, base + 2, tj, c.j(BIRCH_LEAF[1], 0.05));
  return crown(ti, tj, c.grid.top(ti, tj) - 1);
}

const BLOSSOM = [0xffb1bd, 0xe96a91, 0xffd3cb, 0xfb8fa7];
export const cherry = (c: Ctx, i: number, j: number) =>
  layered(c, i, j, 3, [1, 2, 2, 1], BLOSSOM, 0x673642, 0.8);

const PINE = [0x218478, 0x3aa086, 0x286570];

/** Layered pine; `tall` adds a broader skirt and two more tiers. Returns the point above its tip. */
export function pine(c: Ctx, ti: number, tj: number, tall: boolean): Vec3 {
  const h = c.H[ti][tj];
  c.reserve(ti, tj);
  c.grid.set(ti, h, tj, c.j(0x5a3d27, 0.05));
  if (tall) {
    c.grid.set(ti, h + 1, tj, c.j(0x5a3d27, 0.05));
    leafLayer(c, ti, tj, h + 2, 2, PINE, 1, 0.1);
    leafLayer(c, ti, tj, h + 3, 1, PINE, 0);
    leafLayer(c, ti, tj, h + 4, 1, PINE, 1);
    c.grid.setIfEmpty(ti, h + 5, tj, c.j(PINE[1], 0.07));
    c.grid.setIfEmpty(ti, h + 6, tj, c.j(PINE[0], 0.07));
  } else {
    leafLayer(c, ti, tj, h + 1, 1, PINE, 0);
    leafLayer(c, ti, tj, h + 2, 1, PINE, 1);
    c.grid.setIfEmpty(ti, h + 3, tj, c.j(PINE[0], 0.07));
    if (c.rng() < 0.6) c.grid.setIfEmpty(ti, h + 4, tj, c.j(PINE[1], 0.07));
  }
  return crown(ti, tj, c.grid.top(ti, tj) - 1);
}

/** Generic stacked-layer canopy: `layers` are leaf-layer half-sizes from the first leaf layer upwards. */
function layered(c: Ctx, ti: number, tj: number, trunk: number, layers: number[], palette: readonly number[], trunkColor: number, cornerDrop: number): Vec3 {
  const h = c.H[ti][tj];
  for (let k = 0; k < trunk; k++) c.grid.set(ti, h + k, tj, c.j(trunkColor, 0.06));
  c.reserve(ti, tj);
  const base = h + trunk;
  layers.forEach((r, n) => leafLayer(c, ti, tj, base + n, r, palette, r === 0 ? 0 : cornerDrop, n === 0 ? 0.12 : 0.06));
  return crown(ti, tj, c.grid.top(ti, tj) - 1);
}

/** Round, full canopy on a short trunk. */
export const roundTree = (c: Ctx, ti: number, tj: number) => layered(c, ti, tj, 2 + (c.rng() < 0.5 ? 1 : 0), [1, 2, 2, 1, 0], LEAF, 0x6b4a2f, 1);
/** Tall, slender poplar-like tree. */
export const tallTree = (c: Ctx, ti: number, tj: number) => layered(c, ti, tj, 5 + (c.rng() < 0.5 ? 1 : 0), [1, 1, 1, 0], LEAF, 0x5e4630, 0.5);
/** Low, bushy broad-leaf tree. */
export const bushyTree = (c: Ctx, ti: number, tj: number) => layered(c, ti, tj, 1, [2, 2, 1], LEAF, 0x6b4a2f, 1);
