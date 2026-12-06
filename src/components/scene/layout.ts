import type { Chunk } from '../../types/chunk';
import { chunkElevation, chunkOrigin, chunks } from '../../data/loadChunks';
import { generateChunk } from './biomes';
import type { ChunkData, Vec3 } from './voxel';

/** Everything the camera, hit boxes, clouds, birds … need to know about where a chunk really is. */
export interface ChunkLayout {
  chunk: Chunk;
  /** World origin: grid cell + hashed xz jitter, y = elevation. */
  origin: Vec3;
  elevation: number;
  data: ChunkData;
  /** Tight world xz bounds of everything solid (overhangs included), at rest. */
  box: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Centre of `box`. */
  cx: number;
  cz: number;
  /** Highest / lowest world y of the chunk at rest (surface decorations … underside tip). */
  topY: number;
  bottomY: number;
}

const cache = new Map<string, ChunkLayout>();

export function chunkLayout(chunk: Chunk): ChunkLayout {
  const hit = cache.get(chunk.id);
  if (hit && hit.chunk === chunk) return hit;
  const data = generateChunk(chunk);
  const origin = chunkOrigin(chunk);
  const b = data.bounds;
  const layout: ChunkLayout = {
    chunk,
    origin,
    elevation: chunkElevation(chunk),
    data,
    box: { minX: origin[0] + b.minX, maxX: origin[0] + b.maxX, minZ: origin[2] + b.minZ, maxZ: origin[2] + b.maxZ },
    cx: origin[0] + (b.minX + b.maxX) / 2,
    cz: origin[2] + (b.minZ + b.maxZ) / 2,
    topY: origin[1] + data.topY,
    bottomY: origin[1] + data.bottomY,
  };
  cache.set(chunk.id, layout);
  return layout;
}

export const allLayouts = (): ChunkLayout[] => chunks.map(chunkLayout);

export interface SceneExtents {
  /** Highest / lowest world y over every chunk (at rest). */
  top: number;
  bottom: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  /** Distance from the world centre to the farthest solid column corner. */
  radius: number;
}

let extents: SceneExtents | null = null;

/** Real extents of the generated archipelago (per-chunk elevation, masks, overhangs and underside tips included). */
export function sceneExtents(): SceneExtents {
  if (extents) return extents;
  let top = -Infinity;
  let bottom = Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const l of allLayouts()) {
    top = Math.max(top, l.topY);
    bottom = Math.min(bottom, l.bottomY);
    minX = Math.min(minX, l.box.minX);
    maxX = Math.max(maxX, l.box.maxX);
    minZ = Math.min(minZ, l.box.minZ);
    maxZ = Math.max(maxZ, l.box.maxZ);
  }
  if (!Number.isFinite(top)) {
    top = 2;
    bottom = -2;
    minX = minZ = -3.5;
    maxX = maxZ = 3.5;
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  let radius = 0;
  for (const l of allLayouts()) {
    for (const [hx, hz] of l.data.hull) radius = Math.max(radius, Math.hypot(l.origin[0] + hx - cx, l.origin[2] + hz - cz));
  }
  extents = { top, bottom, minX, maxX, minZ, maxZ, cx, cz, radius: Math.max(radius, 4) };
  return extents;
}

/** Vertical extent of the whole world (derived from the generated chunks): highest surface and deepest underside. */
export function worldYRange(): { top: number; bottom: number } {
  const e = sceneExtents();
  return { top: e.top, bottom: e.bottom };
}
