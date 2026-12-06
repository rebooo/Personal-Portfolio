import type { Biome, Chunk } from '../../../types/chunk';
import {
  COLUMNS as N,
  LANDING_COLS,
  LANDING_DEPTH,
  LANDING_H,
  SURFACE_MAX,
  VOXEL,
  chunks,
} from '../../../data/loadChunks';
import {
  CELL_EMPTY,
  KMAX,
  KMIN,
  VoxelGrid,
  columnToLocal,
  hashString,
  makeNoise,
  mulberry32,
  shade,
  type ChunkData,
  type Feature,
  type Vec3,
} from '../voxel';
import { propBoxes, propFeatures } from '../props';
import { makeLocalHelpers, type BiomeSpec, type Ctx } from './ctx';
import { beacon } from './beacon';
import { library } from './library';
import { mountain } from './mountain';
import { plains } from './plains';
import { addMagma, addOre, addVines, buildUnderside, underTips } from './underside';
import { workshop } from './workshop';

/** Biome registry – add a new biome by adding one entry (and the `Biome` union member). */
export const BIOME_SPECS: Record<Biome, BiomeSpec> = { plains, workshop, library, beacon, mountain };

const PATH = [0x9a7f57, 0x8c7350, 0xa38a60];

/** The 2-wide, LANDING_DEPTH-deep pads at the middle of all four edges, where bridges land (same on every chunk). */
function landingCells(): [number, number][] {
  const out: [number, number][] = [];
  for (const a of LANDING_COLS) {
    for (let d = 0; d < LANDING_DEPTH; d++) {
      out.push([N - 1 - d, a], [d, a], [a, N - 1 - d], [a, d]);
    }
  }
  return out;
}

const cache = new Map<string, ChunkData>();

function featureTop(f: Feature): number {
  switch (f.kind) {
    case 'smoke':
      return f.pos[1] + 0.3;
    case 'lantern':
      return f.pos[1] + 1.4;
    case 'trophy':
      return f.pos[1] + 1;
    case 'campfire':
      return f.pos[1] + 0.5;
    case 'floatingBook':
      return f.pos[1] + 0.3;
    case 'anvilGlow':
      return f.pos[1] + 0.7;
    default:
      return -Infinity;
  }
}

/** Deterministic procedural voxels for a chunk (memoised; same chunk id → same island each load). */
export function generateChunk(chunk: Chunk): ChunkData {
  const cacheKey = `${chunk.id}|${chunk.biome}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const spec = BIOME_SPECS[chunk.biome] ?? BIOME_SPECS.plains;
  const rng = mulberry32(hashString(chunk.id));
  const noise = makeNoise(rng);
  const grid = new VoxelGrid();
  const H: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(1));
  const decor: ChunkData['decor'] = [];
  const reserved = new Set<string>();
  const [ai, aj] = spec.anchor;
  const lavaSurface: Vec3[] = [];
  const lavaTips: Vec3[] = [];

  const ctx: Ctx = {
    rng,
    noise,
    grid,
    H,
    decor,
    features: [],
    lavaSurface,
    lavaTips,
    prop: chunk.prop,
    anchor: spec.anchor,
    keepOut: spec.keepOut,
    reserved,
    j: (color, amt = 0.06) => shade(color, 1 - amt + rng() * amt * 2),
    pick: (arr) => arr[Math.floor(rng() * arr.length)],
    blocked: (i, j) => Math.max(Math.abs(i - ai), Math.abs(j - aj)) <= spec.keepOut || reserved.has(`${i},${j}`),
    ...makeLocalHelpers(grid, H, decor, reserved),
  };

  // 1. heightmap, biome shaping, flat landing pads (+ reserved ring) and the flat clearing around the prop
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) H[i][j] = Math.max(1, spec.height(ctx, i, j));
  const ci = Math.round(ai);
  const cj = Math.round(aj);
  spec.shape?.(ctx);
  for (let i = ci - 1; i <= ci + 1; i++) {
    for (let j = cj - 1; j <= cj + 1; j++) if (i >= 0 && j >= 0 && i < N && j < N) H[i][j] = spec.clearingH;
  }
  const landing = landingCells();
  for (const [i, j] of landing) H[i][j] = LANDING_H;
  for (const a of [LANDING_COLS[0] - 1, ...LANDING_COLS, LANDING_COLS[1] + 1]) {
    for (let d = 0; d <= LANDING_DEPTH; d++) {
      reserved.add(`${N - 1 - d},${a}`);
      reserved.add(`${d},${a}`);
      reserved.add(`${a},${N - 1 - d}`);
      reserved.add(`${a},${d}`);
    }
  }

  // 2. terrain (top + body per column), landing pads painted as packed-dirt path
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const h = H[i][j];
      for (let k = 0; k < h; k++) {
        const col = k === h - 1 ? spec.top(ctx, i, j, h) : spec.body(ctx, i, j, k, h);
        grid.set(i, k, j, ctx.j(col, 0.04));
      }
    }
  }
  for (const [i, j] of landing) grid.set(i, LANDING_H - 1, j, ctx.j(PATH[(i + j) % 3], 0.04));

  // 3. tapered rocky underside
  const depth = buildUnderside(ctx);

  // 4. biome detailing, then the chunk's prop (decorations avoid its clearing)
  spec.decorate(ctx);
  const [lx, lz] = columnToLocal(ai, aj);
  const anchor: Vec3 = [lx, H[ci][cj] * VOXEL, lz];
  if (chunk.prop) {
    decor.push(...propBoxes(chunk.prop, anchor));
    ctx.features.push(...propFeatures(chunk.prop, anchor));
  }

  // 5. ore, magma pockets, hanging vines / roots
  addOre(ctx);
  lavaTips.push(...addMagma(ctx, spec));
  const vines = addVines(ctx, spec);

  // 6. extents
  let top = 0;
  let bottom = 0;
  for (let k = KMAX; k >= KMIN; k--) {
    let found = false;
    for (let i = 0; i < N && !found; i++) for (let j = 0; j < N; j++) if (grid.kind(i, k, j) !== CELL_EMPTY) found = true;
    if (found) {
      top = (k + 1) * VOXEL;
      break;
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) bottom = Math.min(bottom, -depth[i][j] * VOXEL);
  for (const b of decor) top = Math.max(top, b.p[1] + b.s[1] / 2);
  for (const f of ctx.features) top = Math.max(top, featureTop(f));
  if (import.meta.env.DEV && top > SURFACE_MAX * VOXEL) {
    console.warn(`[biomes] chunk "${chunk.id}" reaches ${top.toFixed(1)} > SURFACE_MAX (${SURFACE_MAX * VOXEL})`);
  }

  const data: ChunkData = {
    grid,
    decor,
    features: ctx.features,
    vines,
    anchor,
    topY: top,
    bottomY: bottom,
    lavaTips,
    lavaSurface,
    tips: underTips(depth),
  };
  cache.set(cacheKey, data);
  return data;
}

/** Vertical extent of the whole world (derived from the generated chunks): highest surface and deepest underside. */
export function worldYRange(): { top: number; bottom: number } {
  let top = 0;
  let bottom = 0;
  for (const c of chunks) {
    const d = generateChunk(c);
    top = Math.max(top, d.topY);
    bottom = Math.min(bottom, d.bottomY);
  }
  return { top, bottom };
}
