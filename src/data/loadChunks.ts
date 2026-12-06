import raw from './chunks.json';
import type { Biome, Chunk } from '../types/chunk';

/** Edge length of one voxel in world units. */
export const VOXEL = 0.5;
/** Voxel columns along each side of a chunk. */
export const COLUMNS = 12;
/** Chunk footprint in world units (COLUMNS × VOXEL = 6). */
export const CHUNK_SIZE = COLUMNS * VOXEL;
/** Gap between neighbouring chunk footprints (bridged by rope-and-plank bridges). */
export const CHUNK_GAP = 1.5;
export const CHUNK_PITCH = CHUNK_SIZE + CHUNK_GAP;
/** Deepest an underside column may hang below the base layer (voxels). */
export const UNDERSIDE_DEPTH = 14;
/** Tallest column any biome may build above the base layer (voxels); trees, monuments and peaks stay below it. */
export const SURFACE_MAX = 14;
/** Surface height (voxels) of the bridge landing pads – every biome carves its pads to exactly this. */
export const LANDING_H = 3;
/** The two centre columns of each edge hold the 2-wide bridge landing. */
export const LANDING_COLS: readonly [number, number] = [COLUMNS / 2 - 1, COLUMNS / 2];
/** How many columns deep the flat landing pad reaches into the chunk. */
export const LANDING_DEPTH = 3;
/** World-space top of the walking surface of a landing pad, chunk-local. */
export const LANDING_Y = LANDING_H * VOXEL;

const BIOMES: readonly Biome[] = ['plains', 'workshop', 'library', 'beacon', 'mountain'];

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

export interface BridgeLink {
  a: string;
  b: string;
  /** Axis the bridge spans: 'x' links grid (x, z) → (x + 1, z); 'z' links (x, z) → (x, z + 1). */
  axis: 'x' | 'z';
}

/** One bridge for every pair of orthogonally adjacent grid cells that both hold a chunk (computed from the data). */
export const bridgeLinks: BridgeLink[] = (() => {
  const byCell = new Map(chunks.map((c) => [c.grid.join(','), c]));
  const out: BridgeLink[] = [];
  for (const c of chunks) {
    const [x, z] = c.grid;
    const east = byCell.get(`${x + 1},${z}`);
    const south = byCell.get(`${x},${z + 1}`);
    if (east) out.push({ a: c.id, b: east.id, axis: 'x' });
    if (south) out.push({ a: c.id, b: south.id, axis: 'z' });
  }
  return out;
})();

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

export function formatDate(date?: string): string {
  if (!date) return '';
  const d = new Date(`${dateKey(date)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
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

/** World-space axis-aligned box (xz) covering every chunk's footprint. */
export const worldBox = (() => {
  const [minX, , minZ] = gridToWorld([worldBounds.minX, worldBounds.minZ]);
  const [maxX, , maxZ] = gridToWorld([worldBounds.maxX, worldBounds.maxZ]);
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
