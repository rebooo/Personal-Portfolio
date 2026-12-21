import type { Biome, Chunk } from '../../../types/chunk';
import {
  COLUMNS as N,
  LANDING_H,
  SURFACE_MAX,
  VOXEL,
  chunkLandings,
  landingCells,
  landingInner,
  landingLocal,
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
  type ChunkData,
  type Feature,
  type Vec3,
} from '../voxel';
import { propBoxes, propFeatures } from '../props';
import { cellKey, createCtx, type BiomeSpec } from './ctx';
import { beacon } from './beacon';
import { arcade } from './arcade';
import { library } from './library';
import { mountain } from './mountain';
import { plains } from './plains';
import { buildShape } from './shape';
import { addMagma, addOre, addVines, buildUnderside, underTips } from './underside';
import { workshop } from './workshop';

/** Biome registry – add a new biome by adding one entry (and the `Biome` union member). */
export const BIOME_SPECS: Record<Biome, BiomeSpec> = { plains, workshop, library, beacon, mountain, arcade };

const cache = new Map<string, ChunkData>();

function featureTop(f: Feature): number {
  switch (f.kind) {
    case 'lamp':
      return f.pos[1] + 1;
    case 'mill':
      return f.pos[1] + 1.62;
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
    case 'flames':
      return Math.max(-Infinity, ...f.sites.map((s) => s[1] + 0.4));
    default:
      return -Infinity;
  }
}

/** Convex hull (monotone chain) of xz points. */
function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

/** Deterministic procedural voxels for a chunk (memoised; same chunk id + neighbours → same island each load). */
export function generateChunk(chunk: Chunk): ChunkData {
  const landings = chunkLandings(chunk.id);
  const cacheKey = `${chunk.id}|${chunk.biome}|${landings.map((l) => `${l.side}${l.a}`).join(',')}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const spec = BIOME_SPECS[chunk.biome] ?? BIOME_SPECS.plains;
  const rng = mulberry32(hashString(chunk.id));
  const noise = makeNoise(rng);
  const grid = new VoxelGrid();
  const shape = buildShape(chunk.id, spec.shape);
  const H: number[][] = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  const c = createCtx({ id: chunk.id, rng, noise, grid, shape, landings, H, prop: chunk.prop, keepOut: spec.keepOut });

  // 1. base heightmap on the island columns
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (c.inside(i, j)) H[i][j] = Math.max(1, spec.height(c, i, j));

  // 2. flat landing pads (only on sides that have a neighbour), reserved with an apron
  for (const l of landings) {
    for (const [i, j] of landingCells(l.side, l.a)) {
      H[i][j] = LANDING_H;
      c.solid.add(cellKey(i, j));
      c.topOverride.set(cellKey(i, j), spec.path[(i + j) % spec.path.length]);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if (c.inside(i + di, j + dj)) c.reserve(i + di, j + dj);
    }
    // Keep a clear forecourt in front of every landing so no structure ever sits on the bridge end.
    for (let d = 0; d <= 3; d++) {
      for (let w = l.a - 1; w <= l.a + 2; w++) {
        const [i, j] = l.side === 'E' ? [N - 1 - d, w] : l.side === 'W' ? [d, w] : l.side === 'S' ? [w, N - 1 - d] : [w, d];
        if (c.inside(i, j)) {
          c.reserve(i, j);
          c.noBuild.add(cellKey(i, j));
        }
      }
    }
  }

  // 3. structures + the prop clearing, then winding paths landing → anchor (+ any extra routes the biome asks for)
  const extra = spec.plan(c) ?? [];
  const ai = Math.round(c.anchor[0]);
  const aj = Math.round(c.anchor[1]);
  for (const l of landings) {
    const from = landingInner(l.side, l.a);
    c.route(from, [ai, aj], spec.path, LANDING_H);
  }
  for (const [a, b, h] of extra) c.route(a, b, spec.path, h);

  // 4. hills / plateaus / terraces (they avoid paths and structures), then cliff ledges along the rim
  spec.relief?.(c);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (!c.inside(i, j)) continue;
      const k = cellKey(i, j);
      if (shape.pinned[i + j * N] || c.reserved.has(k) || c.solid.has(k) || c.pathSet.has(k)) continue;
      const d = shape.dist[i + j * N];
      if (d > 2.2 || noise(i * 1.3 + 2, j * 1.3 + 5) < 0.46) continue; // sheer stretches stay sheer
      H[i][j] = Math.max(1, H[i][j] - (d < 1.2 ? 2 : 1));
    }
  }

  // 5. terrain (top + body per column)
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const h = H[i][j];
      for (let k = 0; k < h; k++) {
        const col = k === h - 1 ? (c.topOverride.get(cellKey(i, j)) ?? spec.top(c, i, j, h)) : spec.body(c, i, j, k, h);
        grid.set(i, k, j, c.j(col, 0.022));
      }
    }
  }

  // 6. tapered rocky underside that follows the mask
  const depth = buildUnderside(c, chunk.biome === 'arcade' ? 0.58 : chunk.biome === 'plains' ? 0.75 : 1);

  // 7. biome detailing, then the chunk's prop (decorations avoid its clearing)
  spec.decorate(c);
  const [lx, lz] = columnToLocal(c.anchor[0], c.anchor[1]);
  const anchor: Vec3 = [lx, H[ai][aj] * VOXEL, lz];
  const decor = c.decor;
  if (chunk.prop) {
    decor.push(...propBoxes(chunk.prop, anchor));
    c.features.push(...propFeatures(chunk.prop, anchor));
  }

  // Every island has room for a ghost; if the biome did not offer a hiding place, the prop will do.
  if (!c.features.some((f) => f.kind === 'boo')) {
    c.features.push({ kind: 'boo', pos: [anchor[0] - 0.5, anchor[1], anchor[2] - 0.6], peek: [0, 0.7, 0], yaw: 0.4 });
  }

  // 8. ore, magma pockets, hanging vines / roots
  addOre(c);
  c.lavaTips.push(...addMagma(c, spec));
  const vines = addVines(c, spec);
  if (c.sprites.length) c.features.push({ kind: 'glows', items: c.sprites });

  // 9. extents: highest point, lowest point, tight xz bounds + hull of what is really solid (overhangs included)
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
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (c.inside(i, j)) bottom = Math.min(bottom, -depth[i][j] * VOXEL);
  for (const b of decor) top = Math.max(top, b.p[1] + b.s[1] / 2);
  for (const b of c.glowDecor) top = Math.max(top, b.p[1] + b.s[1] / 2);
  for (const f of c.features) top = Math.max(top, featureTop(f));
  if (import.meta.env.DEV && top > SURFACE_MAX * VOXEL) {
    console.warn(`[biomes] chunk "${chunk.id}" reaches ${top.toFixed(1)} > SURFACE_MAX (${SURFACE_MAX * VOXEL})`);
  }

  let minI = N;
  let maxI = -1;
  let minJ = N;
  let maxJ = -1;
  const corners: [number, number][] = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      let used = false;
      for (let k = KMIN; k <= KMAX && !used; k++) used = grid.kind(i, k, j) !== CELL_EMPTY;
      if (!used) continue;
      minI = Math.min(minI, i);
      maxI = Math.max(maxI, i);
      minJ = Math.min(minJ, j);
      maxJ = Math.max(maxJ, j);
      const [x, z] = columnToLocal(i, j);
      const h = VOXEL / 2;
      corners.push([x - h, z - h], [x + h, z - h], [x - h, z + h], [x + h, z + h]);
    }
  }
  const lo = columnToLocal(Math.min(minI, maxI), Math.min(minJ, maxJ));
  const hi = columnToLocal(Math.max(minI, maxI), Math.max(minJ, maxJ));
  const bounds = { minX: lo[0] - VOXEL / 2, maxX: hi[0] + VOXEL / 2, minZ: lo[1] - VOXEL / 2, maxZ: hi[1] + VOXEL / 2 };

  const data: ChunkData = {
    grid,
    decor,
    glowDecor: c.glowDecor,
    features: c.features,
    vines,
    flora: c.flora,
    floraSway: c.floraSway,
    anchor,
    topY: top,
    bottomY: bottom,
    lavaTips: c.lavaTips,
    lavaSurface: c.lavaSurface,
    tips: underTips(depth),
    mask: shape.mask,
    bounds,
    hull: convexHull(corners),
    landings: landings.map((l) => ({ link: l.link, ...landingLocal(l.side, l.a) })),
    paths: c.paths,
    heights: Uint8Array.from({ length: N * N }, (_, n) => H[n % N][Math.floor(n / N)]),
  };
  cache.set(cacheKey, data);
  return data;
}
