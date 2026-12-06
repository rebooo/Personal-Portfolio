import type { Prop } from '../../../types/chunk';
import { COLUMNS as N, VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type DecorBox, type Feature, type Rng, type SetOpts, type Vec3, type VoxelGrid } from '../voxel';

/** Everything a biome needs while generating one chunk (chunk-local space; deterministic per chunk id). */
export interface Ctx {
  rng: Rng;
  noise: (x: number, z: number) => number;
  grid: VoxelGrid;
  /** Surface height (voxels above k = 0) of every column – kept current by whoever raises / lowers terrain. */
  H: number[][];
  decor: DecorBox[];
  features: Feature[];
  /** Rising-ember spawn points (tops of surface lava, chunk-local). */
  lavaSurface: Vec3[];
  /** Falling-ember spawn points (bottoms of lava drips / magma, chunk-local). */
  lavaTips: Vec3[];
  /** The `prop` field of the chunk (biomes avoid duplicating it). */
  prop?: Prop;
  anchor: [number, number];
  keepOut: number;
  /** Cells decorations must avoid (landing pads, the prop clearing, ponds, props …). */
  reserved: Set<string>;
  /** Jittered colour. */
  j: (color: number, amt?: number) => number;
  pick: <T>(arr: readonly T[]) => T;
  blocked: (i: number, j: number) => boolean;
  /** Write a voxel. */
  put: (i: number, k: number, j: number, color: number, opts?: SetOpts) => void;
  /** Chunk-local position of the centre of a column's top surface. */
  surf: (i: number, j: number) => Vec3;
  box: (p: Vec3, s: Vec3 | number, c: number, rotY?: number) => void;
  reserve: (i: number, j: number) => void;
  reserveRect: (i0: number, i1: number, j0: number, j1: number) => void;
  /** Set the heights of a rectangle of columns. */
  flat: (i0: number, i1: number, j0: number, j1: number, h: number) => void;
}

export interface BiomeSpec {
  /** Column (may be fractional) where the chunk's `prop` stands; a flat clearing is carved around it. */
  anchor: [number, number];
  /** Decorations keep this Chebyshev distance from the anchor. */
  keepOut: number;
  /** Height (voxels) of the flat clearing around the anchor. */
  clearingH: number;
  /** Grassy biomes grow green vines, the rest brown roots. */
  grassy: boolean;
  /** [min, max] magma pockets on the underside. */
  magma: [number, number];
  height: (c: Ctx, i: number, j: number) => number;
  /** Optional height post-processing (ponds, terraces, flat pads …); runs before the landings are carved. */
  shape?: (c: Ctx) => void;
  top: (c: Ctx, i: number, j: number, h: number) => number;
  body: (c: Ctx, i: number, j: number, k: number, h: number) => number;
  /** Place trees, structures and features. Runs after terrain + underside exist. */
  decorate: (c: Ctx) => void;
}

export const inRange = (n: number) => n >= 0 && n < N;
export const cellKey = (i: number, j: number) => `${i},${j}`;

/** Pick up to `count` free cells in [lo..hi]² (Chebyshev-spaced by `minDist`). */
export function scatter(
  c: Ctx,
  count: number,
  minDist: number,
  i0: number,
  i1: number,
  j0: number,
  j1: number,
  ok: (i: number, j: number) => boolean = () => true,
): [number, number][] {
  const out: [number, number][] = [];
  for (let tries = 0; tries < 80 && out.length < count; tries++) {
    const i = i0 + Math.floor(c.rng() * (i1 - i0 + 1));
    const j = j0 + Math.floor(c.rng() * (j1 - j0 + 1));
    if (c.blocked(i, j) || !ok(i, j)) continue;
    if (out.some(([a, b]) => Math.max(Math.abs(a - i), Math.abs(b - j)) < minDist)) continue;
    out.push([i, j]);
  }
  return out;
}

export function makeLocalHelpers(grid: VoxelGrid, H: number[][], decor: DecorBox[], reserved: Set<string>) {
  return {
    put: (i: number, k: number, j: number, color: number, opts?: SetOpts) => grid.set(i, k, j, color, opts),
    surf: (i: number, j: number): Vec3 => {
      const [x, z] = columnToLocal(i, j);
      return [x, H[Math.round(i)][Math.round(j)] * VOXEL, z];
    },
    box: (p: Vec3, s: Vec3 | number, c: number, rotY?: number) => {
      decor.push({ p, s: typeof s === 'number' ? [s, s, s] : s, c, rotY });
    },
    reserve: (i: number, j: number) => reserved.add(cellKey(i, j)),
    reserveRect: (i0: number, i1: number, j0: number, j1: number) => {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) reserved.add(cellKey(i, j));
    },
    flat: (i0: number, i1: number, j0: number, j1: number, h: number) => {
      for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
        for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) H[i][j] = h;
      }
    },
  };
}
