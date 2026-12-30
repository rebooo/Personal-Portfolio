import raw from './chunks.json';
import type { Biome, Chunk } from '../types/chunk';
import { hash01, hashString } from './hash';

/** Edge length of one voxel in world units. */
export const VOXEL = 0.5;
/** Voxel columns along each side of a chunk's bounds (organic shape masks live inside). */
export const COLUMNS = 14;
/** Chunk bounds in world units (COLUMNS × VOXEL = 7). */
export const CHUNK_SIZE = COLUMNS * VOXEL;
/** Gap between neighbouring chunk bounds (bridged by rope bridges / stepping stones). */
export const CHUNK_GAP = 3.8;
export const CHUNK_PITCH = CHUNK_SIZE + CHUNK_GAP;
/** Deepest an underside column may hang below the base layer (voxels). */
export const UNDERSIDE_DEPTH = 14;
/** Tallest column any biome may build above the base layer (voxels); trees, monuments and peaks stay below it. */
export const SURFACE_MAX = 14;
/** Surface height (voxels) of the bridge landing pads – every biome carves its pads to exactly this. */
export const LANDING_H = 3;
/** How many columns deep the flat landing pad reaches into the chunk. */
export const LANDING_DEPTH = 3;
/** World-space top of the walking surface of a landing pad, chunk-local. */
export const LANDING_Y = LANDING_H * VOXEL;
/** Max random xz offset of a chunk origin from its grid cell centre (world units). */
export const JITTER_XZ = 0.35;

const BIOMES: readonly Biome[] = ['plains', 'workshop', 'library', 'beacon', 'mountain', 'arcade'];

/** Default island elevation (world units) per biome; `Chunk.elevation` overrides it. */
const BIOME_ELEVATION: Record<Biome, number> = { beacon: 1.9, plains: 0.95, library: -0.5, workshop: -0.35, mountain: 1.5, arcade: -1.25 };

export const chunks: Chunk[] = raw as unknown as Chunk[];

if (import.meta.env.DEV) {
  const ids = new Set<string>();
  const cells = new Set<string>();
  for (const c of chunks) {
    if (ids.has(c.id)) console.warn(`[chunks] duplicate id "${c.id}"`);
    ids.add(c.id);
    const key = c.grid.join(',');
    if (cells.has(key)) console.warn(`[chunks] duplicate grid cell [${key}] (chunk "${c.id}")`);
    cells.add(key);
    if (!BIOMES.includes(c.biome)) console.warn(`[chunks] unknown biome "${c.biome}" (chunk "${c.id}")`);
    if (!Number.isInteger(c.grid[0]) || !Number.isInteger(c.grid[1])) {
      console.warn(`[chunks] grid should be integers (chunk "${c.id}")`);
    }
  }
}

/** Island height above the plane (world units): explicit `elevation`, else the biome default + a small hashed jitter (±0.2). */
export function chunkElevation(c: Chunk): number {
  if (typeof c.elevation === 'number' && Number.isFinite(c.elevation)) return c.elevation;
  return (BIOME_ELEVATION[c.biome] ?? 0) + (hash01(`${c.id}|elev`) - 0.5) * 0.4;
}

/** Deterministic xz offset of a chunk origin from its grid cell (breaks up the lattice). */
export function chunkJitter(c: Chunk): [number, number] {
  return [(hash01(`${c.id}|jx`) * 2 - 1) * JITTER_XZ, (hash01(`${c.id}|jz`) * 2 - 1) * JITTER_XZ];
}

/** World position of a chunk's origin (centre of its bounds at the base layer): grid pitch + jitter, y = elevation. */
export function chunkOrigin(c: Chunk): [number, number, number] {
  const [jx, jz] = chunkJitter(c);
  return [c.grid[0] * CHUNK_PITCH + jx, chunkElevation(c), c.grid[1] * CHUNK_PITCH + jz];
}

/** Which edge of a chunk: E = +x, W = −x, S = +z, N = −z. */
export type Side = 'E' | 'W' | 'S' | 'N';

/** A bridge landing on one edge of a chunk: 2 columns wide starting at column `a` along that edge. */
export interface Landing {
  side: Side;
  a: number;
  other: string;
  link: number;
}

/** First / last landing column start (keeps the 2-wide pad clear of the corners). */
const LAND_MIN = 3;
const LAND_MAX = COLUMNS - 5;

/** Columns (i, j) of a landing pad: 2 wide, LANDING_DEPTH deep from the edge. */
export function landingCells(side: Side, a: number): [number, number][] {
  const out: [number, number][] = [];
  for (let d = 0; d < LANDING_DEPTH; d++) {
    for (const w of [a, a + 1]) {
      if (side === 'E') out.push([COLUMNS - 1 - d, w]);
      else if (side === 'W') out.push([d, w]);
      else if (side === 'S') out.push([w, COLUMNS - 1 - d]);
      else out.push([w, d]);
    }
  }
  return out;
}

/** Column just inside the pad's inner end (the path starts here), for each of the 2 lanes. */
export function landingInner(side: Side, a: number): [number, number] {
  const d = LANDING_DEPTH;
  if (side === 'E') return [COLUMNS - 1 - d, a];
  if (side === 'W') return [d, a];
  if (side === 'S') return [a, COLUMNS - 1 - d];
  return [a, d];
}

/** Chunk-local deck-end point of a landing (outer face of the pad, centred across it) and the outward direction. */
export function landingLocal(side: Side, a: number): { x: number; z: number; nx: number; nz: number } {
  const half = CHUNK_SIZE / 2;
  const c = (a + 0.5 - (COLUMNS - 1) / 2) * VOXEL;
  if (side === 'E') return { x: half, z: c, nx: 1, nz: 0 };
  if (side === 'W') return { x: -half, z: c, nx: -1, nz: 0 };
  if (side === 'S') return { x: c, z: half, nx: 0, nz: 1 };
  return { x: c, z: -half, nx: 0, nz: -1 };
}

export interface BridgeLink {
  a: string;
  b: string;
  /** Axis the link spans: 'x' links grid (x, z) → (x + 1, z); 'z' links (x, z) → (x, z + 1). */
  axis: 'x' | 'z';
  aSide: Side;
  bSide: Side;
  /** Landing column (start of the 2-wide pad) on chunk A / chunk B – off-centre, picked from the pair key. */
  aCol: number;
  bCol: number;
  /** Rope-and-plank bridge, or floating stepping stones (big height difference or chosen by the pair hash). */
  style: 'bridge' | 'stones';
  /** 0..1 hash of the pair (phases, stone layout). */
  seed: number;
}

/** One link for every pair of orthogonally adjacent grid cells that both hold a chunk (computed from the data). */
export const bridgeLinks: BridgeLink[] = (() => {
  const connected = chunks.filter(c => !c.detached);
  const byCell = new Map(connected.map((c) => [c.grid.join(','), c]));
  const out: BridgeLink[] = [];
  const make = (ca: Chunk, cb: Chunk, axis: 'x' | 'z') => {
    const [lo, hi] = ca.id < cb.id ? [ca.id, cb.id] : [cb.id, ca.id];
    const key = `${lo}~${hi}`;
    const centre = (LAND_MIN + LAND_MAX) / 2;
    const aCol = Math.round(centre + (hash01(`${key}|a`) * 2 - 1) * ((LAND_MAX - LAND_MIN) / 2));
    const delta = Math.floor(hash01(`${key}|b`) * 5) - 2;
    const bCol = Math.min(LAND_MAX, Math.max(LAND_MIN, aCol + (delta === 0 ? (hash01(`${key}|c`) < 0.5 ? -1 : 1) : delta)));
    const dy = Math.abs(chunkElevation(ca) - chunkElevation(cb));
    const style: BridgeLink['style'] = dy > 1.0 || hashString(`${key}|link`) % 3 === 0 ? 'stones' : 'bridge';
    out.push({
      a: ca.id,
      b: cb.id,
      axis,
      aSide: axis === 'x' ? 'E' : 'S',
      bSide: axis === 'x' ? 'W' : 'N',
      aCol,
      bCol,
      style,
      seed: hash01(`${key}|seed`),
    });
  };
  for (const c of connected) {
    const [x, z] = c.grid;
    const east = byCell.get(`${x + 1},${z}`);
    const south = byCell.get(`${x},${z + 1}`);
    if (east) make(c, east, 'x');
    if (south) make(c, south, 'z');
  }
  return out;
})();

const landingsById = (() => {
  const m = new Map<string, Landing[]>();
  bridgeLinks.forEach((l, link) => {
    (m.get(l.a) ?? m.set(l.a, []).get(l.a)!).push({ side: l.aSide, a: l.aCol, other: l.b, link });
    (m.get(l.b) ?? m.set(l.b, []).get(l.b)!).push({ side: l.bSide, a: l.bCol, other: l.a, link });
  });
  return m;
})();

/** Landings of a chunk (only on sides that have a neighbouring chunk). */
export function chunkLandings(id: string): Landing[] {
  return landingsById.get(id) ?? [];
}

export function getChunk(id: string | null | undefined): Chunk | undefined {
  return id ? chunks.find((c) => c.id === id) : undefined;
}

/** Latest chunk by date (YYYY-MM or YYYY-MM-DD compare lexicographically after padding). */
export function getLatestChunk(): Chunk | undefined {
  let best: Chunk | undefined;
  for (const c of chunks) {
    if (!c.date) continue;
    if (!best || dateKey(c.date) > dateKey(best.date!)) best = c;
  }
  return best;
}

export function dateKey(date: string): string {
  return date.length === 7 ? `${date}-01` : date;
}

/** A table, not `toLocaleDateString`: waking Intl costs a phone some 50 ms, mid-visit. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(date?: string): string {
  if (!date) return '';
  const d = new Date(`${dateKey(date)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export const worldBounds = (() => {
  if (chunks.length === 0) return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const c of chunks) {
    minX = Math.min(minX, c.grid[0]);
    maxX = Math.max(maxX, c.grid[0]);
    minZ = Math.min(minZ, c.grid[1]);
    maxZ = Math.max(maxZ, c.grid[1]);
  }
  return { minX, maxX, minZ, maxZ };
})();

export function gridToWorld([x, z]: [number, number]): [number, number, number] {
  return [x * CHUNK_PITCH, 0, z * CHUNK_PITCH];
}

/** World-space axis-aligned box (xz) covering every chunk's bounds (real origins, incl. jitter). */
export const worldBox = (() => {
  if (chunks.length === 0) return { minX: -3.5, maxX: 3.5, minZ: -3.5, maxZ: 3.5, cx: 0, cz: 0, width: 7, depth: 7 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const c of chunks) {
    const [ox, , oz] = chunkOrigin(c);
    minX = Math.min(minX, ox);
    maxX = Math.max(maxX, ox);
    minZ = Math.min(minZ, oz);
    maxZ = Math.max(maxZ, oz);
  }
  const h = CHUNK_SIZE / 2;
  return {
    minX: minX - h,
    maxX: maxX + h,
    minZ: minZ - h,
    maxZ: maxZ + h,
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    width: maxX - minX + CHUNK_SIZE,
    depth: maxZ - minZ + CHUNK_SIZE,
  };
})();
