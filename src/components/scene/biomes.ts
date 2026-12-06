import type { Biome, Chunk } from '../../types/chunk';
import { COLUMNS as N, VOXEL } from '../../data/loadChunks';
import {
  VoxelGrid,
  columnToLocal,
  hashString,
  makeNoise,
  mixColor,
  mulberry32,
  shade,
  shuffled,
  type ChunkData,
  type Rng,
  type Vec3,
} from './voxel';

const DIRT = [0x6b4a2f, 0x7a5535];
const STONE = 0x4a3a30;
const LAVA = [0xff6a1a, 0xffb02e];

interface Ctx {
  rng: Rng;
  noise: (x: number, z: number) => number;
  grid: VoxelGrid;
  /** Number of surface voxels above k=0 for each column. */
  H: number[][];
  anchor: [number, number];
  keepOut: number;
  /** Extra cells decorations must avoid. */
  reserved: Set<string>;
  /** Jittered colour. */
  j: (color: number, amt?: number) => number;
  pick: <T>(arr: readonly T[]) => T;
  blocked: (i: number, j: number) => boolean;
}

interface Extras {
  beam?: Vec3;
}

/** A biome = how the surface is shaped/coloured + what decorations sit on it. */
export interface BiomeSpec {
  /** Column where the prop stands (a flat clearing is carved around it). */
  anchor: [number, number];
  /** Decorations keep this Chebyshev distance from the anchor. */
  keepOut: number;
  /** Chance a hanging column ends in lava. */
  lavaChance: number;
  height: (c: Ctx, i: number, j: number) => number;
  top: (c: Ctx, i: number, j: number, h: number) => number;
  body: (c: Ctx, i: number, j: number, k: number, h: number) => number;
  decorate: (c: Ctx) => Extras | void;
  /** Height of the flat clearing around the anchor. */
  clearingH: number;
}

const inRange = (n: number) => n >= 0 && n < N;

function scatter(
  c: Ctx,
  count: number,
  minDist: number,
  lo: number,
  hi: number,
  ok: (i: number, j: number) => boolean = () => true,
): [number, number][] {
  const out: [number, number][] = [];
  for (let tries = 0; tries < 60 && out.length < count; tries++) {
    const i = lo + Math.floor(c.rng() * (hi - lo + 1));
    const j = lo + Math.floor(c.rng() * (hi - lo + 1));
    if (c.blocked(i, j) || !ok(i, j)) continue;
    if (out.some(([a, b]) => Math.max(Math.abs(a - i), Math.abs(b - j)) < minDist)) continue;
    out.push([i, j]);
  }
  return out;
}

function leafyTree(c: Ctx, ti: number, tj: number) {
  const h = c.H[ti][tj];
  const trunk = 1 + (c.rng() < 0.4 ? 1 : 0);
  for (let k = 0; k < trunk; k++) c.grid.set(ti, h + k, tj, c.j(0x6b4a2f, 0.05));
  const base = h + trunk;
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      if (di !== 0 && dj !== 0 && c.rng() < 0.4) continue;
      c.grid.setIfEmpty(ti + di, base, tj + dj, c.j(0x3f7a2a, 0.08));
    }
  }
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      if (Math.abs(di) + Math.abs(dj) > 1) continue;
      c.grid.setIfEmpty(ti + di, base + 1, tj + dj, c.j(0x4f8f34, 0.08));
    }
  }
  if (c.rng() < 0.5) c.grid.setIfEmpty(ti, base + 2, tj, c.j(0x5a9f3c, 0.06));
}

function pine(c: Ctx, ti: number, tj: number) {
  const h = c.H[ti][tj];
  c.grid.set(ti, h, tj, c.j(0x5a3d27, 0.05));
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) c.grid.setIfEmpty(ti + di, h + 1, tj + dj, c.j(0x2f5a2a, 0.07));
  }
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      if (Math.abs(di) + Math.abs(dj) <= 1) c.grid.setIfEmpty(ti + di, h + 2, tj + dj, c.j(0x3b6b30, 0.07));
    }
  }
  c.grid.setIfEmpty(ti, h + 3, tj, c.j(0x2f5a2a, 0.07));
  if (c.rng() < 0.6) c.grid.setIfEmpty(ti, h + 4, tj, c.j(0x3b6b30, 0.07));
}

const PLAINS_TOPS = [0x5f8f3a, 0x6fa344, 0x679a3f];
const POND = (i: number, j: number) => i >= 5 && i <= 6 && j >= 1 && j <= 2;

const plains: BiomeSpec = {
  anchor: [4, 4],
  keepOut: 1,
  lavaChance: 0.1,
  clearingH: 2,
  height: (c, i, j) => {
    if (POND(i, j)) return 1;
    const n = c.noise(i, j);
    return 2 + (n > 0.6 ? 1 : 0) + (n > 0.86 ? 1 : 0);
  },
  top: (c, i, j) => (POND(i, j) ? 0x2d5f5a : c.pick(PLAINS_TOPS)),
  body: (c) => c.pick(DIRT),
  decorate: (c) => {
    for (let i = 5; i <= 6; i++) for (let j = 1; j <= 2; j++) c.reserved.add(`${i},${j}`);
    // keep trees a cell away from the pond
    for (let i = 4; i <= 7; i++) for (let j = 0; j <= 3; j++) c.reserved.add(`${i},${j}`);
    const count = 3 + Math.floor(c.rng() * 3);
    for (const [i, j] of scatter(c, count, 3, 1, 6)) leafyTree(c, i, j);
    for (const [i, j] of scatter(c, 2, 2, 0, 7)) {
      c.grid.set(i, c.H[i][j], j, c.rng() < 0.5 ? 0xffd23f : 0xff7a9a, { s: 0.4 });
    }
  },
};

const SAND_TOP = [0xa8784e, 0xc49a6c, 0xd8b48a, 0xc49a6c];
const workshop: BiomeSpec = {
  anchor: [4, 4],
  keepOut: 1,
  lavaChance: 0.2,
  clearingH: 2,
  height: (c, i, j) => 1 + Math.floor(c.noise(i, j) * 3.99),
  top: (c, _i, _j, h) => c.j(SAND_TOP[Math.min(3, h - 1)], 0.03),
  body: (_c, _i, _j, k) => (k % 2 ? 0xb98a5c : 0xa8784e),
  decorate: (c) => {
    for (const [i, j] of scatter(c, 3, 2, 0, 7)) {
      const h = c.H[i][j];
      c.grid.set(i, h, j, c.j(0x8a5a2b, 0.06));
      if (c.rng() < 0.4) c.grid.set(i, h + 1, j, c.j(0x9a6a35, 0.06));
    }
  },
};

const MOSS = [0x3f6b2f, 0x4a7a35, 0x35602a];
const library: BiomeSpec = {
  anchor: [5, 5],
  keepOut: 2,
  lavaChance: 0.15,
  clearingH: 1,
  height: (c, i, j) => 1 + (c.noise(i, j) > 0.55 ? 1 : 0),
  top: (c) => c.pick(MOSS),
  body: (c) => c.pick(DIRT),
  decorate: (c) => {
    for (const [i, j] of scatter(c, 9, 2, 1, 6)) pine(c, i, j);
  },
};

const BEACON_C = 2; // centre column of the 3×3 base / pillar
const onBeaconBase = (i: number, j: number) =>
  Math.abs(i - BEACON_C) <= 1 && Math.abs(j - BEACON_C) <= 1;
const beacon: BiomeSpec = {
  anchor: [5, 5],
  keepOut: 1,
  lavaChance: 0.35,
  clearingH: 2,
  height: (c, i, j) => (onBeaconBase(i, j) ? 3 : 2 + (c.noise(i, j) > 0.78 ? 1 : 0)),
  top: (c, i, j) => (onBeaconBase(i, j) ? 0xa9abb2 : c.rng() < 0.5 ? 0x7d7f86 : 0x9a9ca3),
  body: (c) => (c.rng() < 0.5 ? 0x5d5f66 : 0x6a6c73),
  decorate: (c) => {
    const base = c.H[BEACON_C][BEACON_C];
    const height = 5;
    for (let k = 0; k < height; k++) c.grid.set(BEACON_C, base + k, BEACON_C, c.j(0xa8dde6, 0.04));
    c.grid.set(BEACON_C, base + height, BEACON_C, 0x9fefff, { glow: true });
    const [x, z] = columnToLocal(BEACON_C, BEACON_C);
    return { beam: [x, (base + height + 1) * VOXEL, z] };
  },
};

const MOUNTAIN_CX = 2.2;
const ROCK = [0x3d302a, 0x5a463b, 0x4a3a31];
const SNOW = [0xe6edf0, 0xcfd9de];
const NEIGH: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const mountain: BiomeSpec = {
  anchor: [5, 5],
  keepOut: 1,
  lavaChance: 0.6,
  clearingH: 2,
  height: (c, i, j) => {
    const d = Math.hypot(i - MOUNTAIN_CX, j - MOUNTAIN_CX);
    const f = Math.max(0, 1 - d / 4.6);
    const h = Math.round(2 + 6.8 * Math.pow(f, 1.15) + (c.noise(i, j) - 0.5) * 1.4);
    return Math.min(9, Math.max(2, h));
  },
  top: (c) => c.pick(ROCK),
  body: (c) => (c.rng() < 0.6 ? 0x3d302a : 0x2f2420),
  decorate: (c) => {
    // snow cap
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const h = c.H[i][j];
        for (let k = 6; k < h; k++) c.grid.set(i, k, j, c.pick(SNOW));
      }
    }
    // lava cracks on exposed slope faces
    const cells = shuffled(
      Array.from({ length: N * N }, (_, n) => [Math.floor(n / N), n % N] as [number, number]),
      c.rng,
    );
    let cracks = 0;
    for (const [i, j] of cells) {
      if (cracks >= 8) break;
      const h = c.H[i][j];
      if (h < 3 || c.blocked(i, j)) continue;
      const exposed: number[] = [];
      for (let k = 1; k <= Math.min(h - 1, 5); k++) {
        if (NEIGH.some(([di, dj]) => !inRange(i + di) || !inRange(j + dj) || c.H[i + di][j + dj] <= k)) {
          exposed.push(k);
        }
      }
      if (exposed.length === 0) continue;
      c.grid.set(i, c.pick(exposed), j, c.pick(LAVA), { glow: true });
      cracks++;
    }
    // a couple of glowing cracks on low ground
    let ground = 0;
    for (const [i, j] of cells) {
      if (ground >= 2) break;
      if (c.H[i][j] === 2 && !c.blocked(i, j)) {
        c.grid.set(i, 1, j, c.pick(LAVA), { glow: true });
        ground++;
      }
    }
  },
};

/** Biome registry – add a new biome by adding one entry (and the `Biome` union member). */
export const BIOME_SPECS: Record<Biome, BiomeSpec> = { plains, workshop, library, beacon, mountain };

const cache = new Map<string, ChunkData>();

/** Deterministic procedural voxels for a chunk (memoised; same chunk id → same island each load). */
export function generateChunk(chunk: Chunk): ChunkData {
  const cacheKey = `${chunk.id}|${chunk.biome}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const spec = BIOME_SPECS[chunk.biome] ?? BIOME_SPECS.plains;
  const rng = mulberry32(hashString(chunk.id));
  const noise = makeNoise(rng);
  const grid = new VoxelGrid();
  const [ai, aj] = spec.anchor;
  const H: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(1));

  const ctx: Ctx = {
    rng,
    noise,
    grid,
    H,
    anchor: spec.anchor,
    keepOut: spec.keepOut,
    reserved: new Set(),
    j: (color, amt = 0.06) => shade(color, 1 - amt + rng() * amt * 2),
    pick: (arr) => arr[Math.floor(rng() * arr.length)],
    blocked: (i, j) =>
      Math.max(Math.abs(i - ai), Math.abs(j - aj)) <= spec.keepOut || ctx.reserved.has(`${i},${j}`),
  };

  // 1. heightmap + flat clearing around the prop anchor
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) H[i][j] = Math.max(1, spec.height(ctx, i, j));
  for (let i = ai - 1; i <= ai + 1; i++) {
    for (let j = aj - 1; j <= aj + 1; j++) if (inRange(i) && inRange(j)) H[i][j] = spec.clearingH;
  }

  // 2. terrain + base slab (2–3 layers: dirt over darker stone)
  const slab: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(2));
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const h = H[i][j];
      for (let k = 0; k < h; k++) {
        const col = k === h - 1 ? spec.top(ctx, i, j, h) : spec.body(ctx, i, j, k, h);
        grid.set(i, k, j, ctx.j(col, 0.04));
      }
      const depth = 2 + (rng() < 0.35 ? 1 : 0);
      slab[i][j] = depth;
      for (let d = 1; d <= depth; d++) {
        const col = d === depth ? STONE : ctx.pick(DIRT);
        grid.set(i, -d, j, ctx.j(col, 0.05));
      }
    }
  }

  // 3. biome decoration
  const extras = spec.decorate(ctx) ?? {};

  // 4. hanging columns (stalactites), some ending in lava
  const lavaTips: Vec3[] = [];
  const count = 6 + Math.floor(rng() * 9);
  const cells = shuffled(
    Array.from({ length: N * N }, (_, n) => [Math.floor(n / N), n % N] as [number, number]),
    rng,
  ).slice(0, count);
  for (const [i, j] of cells) {
    const len = 2 + Math.floor(Math.pow(rng(), 1.4) * 9);
    const start = -slab[i][j] - 1;
    const darkBias = rng() < 0.35 ? 0x3a2f2a : 0x6b4a2f;
    const lava = len >= 4 && rng() < spec.lavaChance;
    const tipLen = lava ? Math.min(len - 1, 1 + Math.floor(rng() * 3)) : 0;
    for (let d = 0; d < len; d++) {
      const fromBottom = len - 1 - d;
      if (fromBottom < tipLen) {
        grid.set(i, start - d, j, fromBottom === 0 ? LAVA[1] : LAVA[0], { glow: true });
      } else {
        const t = len > 1 ? d / (len - 1) : 0;
        grid.set(i, start - d, j, ctx.j(mixColor(darkBias, 0x241a16, t * 0.9), 0.05));
      }
    }
    if (lava) {
      const [x, z] = columnToLocal(i, j);
      lavaTips.push([x, (start - len + 1) * VOXEL, z]);
    }
  }

  // 5. flatten to render lists
  const { solid, glow, topY } = grid.toVoxels();
  const lavaSurface = glow
    .filter((v) => v.y > 0 && LAVA.includes(v.color))
    .map((v): Vec3 => [v.x, v.y + (v.s * VOXEL) / 2, v.z]);
  const [lx, lz] = columnToLocal(ai, aj);
  const anchorY = H[ai][aj] * VOXEL;
  const data: ChunkData = {
    solid,
    glow,
    anchor: [lx, anchorY, lz],
    topY: Math.max(topY, anchorY + 1.1),
    beam: extras.beam,
    lavaTips,
    lavaSurface,
  };
  cache.set(cacheKey, data);
  return data;
}
