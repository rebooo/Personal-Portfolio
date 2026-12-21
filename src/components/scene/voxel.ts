import { COLUMNS, SURFACE_MAX, UNDERSIDE_DEPTH, VOXEL } from '../../data/loadChunks';
import { hashString, mulberry32, type Rng } from '../../data/hash';

export { hashString, mulberry32, type Rng };

export type Vec3 = [number, number, number];

/**
 * A small lit box in chunk-local space (centre `p`, size `s`, optional yaw about its own centre). Everything that
 * is not grid-aligned – flowers, fences, crates, book shelves, posts – is described this way and merged into
 * ONE vertex-coloured geometry per chunk.
 */
export interface DecorBox {
  p: Vec3;
  s: Vec3;
  c: number;
  rotY?: number;
  /** Optional tilt about the box's own x / z axes (applied before the yaw) – crystals, sloped roofs, leaning planks. */
  rotX?: number;
  rotZ?: number;
}

/** A soft additive glow billboard (lanterns, windows, braziers, runes, crystals): chunk-local position, tint and size. */
export interface GlowSprite {
  p: Vec3;
  color: number;
  /** World-unit diameter. */
  size: number;
  /** 0 = warm flicker, 1 = slow pulse, 2 = steady. */
  mode: 0 | 1 | 2;
  /** Brightness by day relative to night (0 = night only, 1 = same). */
  day: number;
  phase: number;
}

/** One hanging vine / root strand (chunk-local): `segs` boxes of ~0.5 each hanging from (x, y, z). */
export interface VineStrand {
  x: number;
  y: number;
  z: number;
  segs: number;
  color: number;
  phase: number;
}

/**
 * Typed, data-driven biome detail rendered by small components in `features/`. Add a new kind here, one
 * component in `features/` and one case in `features/index.tsx`; any biome can then emit it.
 */
export type Feature =
  | { kind: 'mill'; pos: Vec3 }
  | { kind: 'spillway'; pos: Vec3 }
  | { kind: 'lavaFall'; pos: Vec3; yaw: number }
  /** Rising pixel smoke puffs. `pos` = emitter (chunk-local). */
  | { kind: 'smoke'; pos: Vec3; scale?: number }
  /** Turning lighthouse lamp; `pos` = centre of the lantern room. */
  | { kind: 'lamp'; pos: Vec3 }
  /** A resident animal or neighbour with a small routine of its own; `pos` = feet, `yaw` = facing. */
  | { kind: 'keeper'; who: KeeperKind; pos: Vec3; yaw: number; range?: number }
  /** The running game on the arcade screen; `pos` = centre of the glass. */
  | { kind: 'screen'; pos: Vec3 }
  /** Boo's hiding place on this island: tucked away at `pos`, peeking out by `peek`. */
  | { kind: 'boo'; pos: Vec3; peek: Vec3; yaw: number; bath?: boolean }
  /** A long pennant that streams in the wind from the top of its pole. */
  | { kind: 'pennant'; pos: Vec3 }
  /** Open book floating above a lectern; `pos` = hover rest position. */
  | { kind: 'floatingBook'; pos: Vec3 }
  /** Flickering emissive furnace mouth + warm point light; `pos` = centre of the opening, `rotY` = facing yaw. */
  | { kind: 'furnaceGlow'; pos: Vec3; rotY: number }
  /** Standing lantern (flickering glow + point light); `pos` = foot. */
  | { kind: 'lantern'; pos: Vec3 }
  /** Campfire flames + warm point light; `pos` = foot. */
  | { kind: 'campfire'; pos: Vec3 }
  /** Glowing hot spot on the anvil face; `pos` = anvil foot. */
  | { kind: 'anvilGlow'; pos: Vec3 }
  /** Hovering, slowly turning gold cup; `pos` = pedestal foot. */
  | { kind: 'trophy'; pos: Vec3 }
  /** Day butterflies around `butterflies` (flower patches) and night fireflies around `fireflies` (tree tops). */
  | { kind: 'critters'; butterflies: Vec3[]; fireflies: Vec3[] }
  /** Soft additive glow sprites (ONE Points per chunk): lanterns, windows, braziers, rune plates, crystals. */
  | { kind: 'glows'; items: GlowSprite[] }
  /** Flickering emissive flame cubes (brazier bowls): `sites` = centre of each flame base. */
  | { kind: 'flames'; sites: Vec3[] }
  /** Sparse warm embers drifting up from `sources` (forge). */
  | { kind: 'embers'; sources: Vec3[] };

export type FeatureKind = Feature['kind'];
export type KeeperKind = 'smith' | 'owl' | 'pelican' | 'goat' | 'cat' | 'ducks' | 'player';

/** Where one landing pad sits on a chunk (chunk-local deck-end point + outward direction). */
export interface LandingInfo {
  link: number;
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export interface ChunkData {
  grid: VoxelGrid;
  decor: DecorBox[];
  /** Small emissive boxes (lantern glass, windows, runes, crystals, flames): ONE unlit geometry per chunk. */
  glowDecor: DecorBox[];
  features: Feature[];
  vines: VineStrand[];
  /** Grass and flowers that lean with the wind: boxes plus how far each vertex row may sway. */
  flora: DecorBox[];
  floraSway: [number, number][];
  /** Surface spot (chunk-local) where the `prop` from chunks.json sits. */
  anchor: Vec3;
  /** Highest point of anything rendered (chunk-local y). */
  topY: number;
  /** Lowest point of the underside (chunk-local y, negative). */
  bottomY: number;
  /** Bottom of lava drips / magma (chunk-local) – falling ember spawn points. */
  lavaTips: Vec3[];
  /** Tops of surface lava voxels (chunk-local) – rising ember spawn points. */
  lavaSurface: Vec3[];
  /** Low points of the underside (chunk-local) the floating debris gathers around. */
  tips: Vec3[];
  /** Footprint mask (column i + j * COLUMNS); 1 = island column (before overhangs). */
  mask: Uint8Array;
  /** Tight chunk-local xz bounds of everything solid (incl. overhangs) – hit box, outline and focus framing. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Convex hull of the occupied columns' corners (chunk-local xz) – camera fit. */
  hull: [number, number][];
  /** Where each landing's deck ends (chunk-local), indexed like the chunk's landings. */
  landings: LandingInfo[];
  /** Final terrain height (voxels) per column (i + j * COLUMNS). */
  heights: Uint8Array;
  /** Winding paths as column lists, landing → clearing (same order as `landings`; extra routes follow). */
  paths: [number, number][][];
}

/** Multiply an 0xRRGGBB colour by a brightness factor. */
export function shade(hex: number, f: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 255) * f)));
  return (r << 16) | (g << 8) | b;
}

export function mixColor(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Smooth-ish 2D value noise over the column grid, output 0..1. */
export function makeNoise(rng: Rng): (x: number, z: number) => number {
  const L = Math.ceil(COLUMNS / 2) + 2;
  const lattice = Array.from({ length: L * L }, () => rng());
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x, z) => {
    const fx = x / 2;
    const fz = z / 2;
    const ix = Math.min(L - 2, Math.max(0, Math.floor(fx)));
    const iz = Math.min(L - 2, Math.max(0, Math.floor(fz)));
    const tx = smooth(Math.min(1, Math.max(0, fx - ix)));
    const tz = smooth(Math.min(1, Math.max(0, fz - iz)));
    const a = lattice[iz * L + ix];
    const b = lattice[iz * L + ix + 1];
    const c = lattice[(iz + 1) * L + ix];
    const d = lattice[(iz + 1) * L + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  };
}

// ── Dense voxel grid ──────────────────────────────────────────────────────────────────────────────────────────

export const CELL_EMPTY = 0;
export const CELL_SOLID = 1;
/** Emissive voxel (lava, magma, glowing caps). */
export const CELL_GLOW = 2;
/** Translucent voxel (pond water). */
export const CELL_WATER = 3;

/** Lowest / highest layer (k) a grid can hold: the deepest underside + a margin, tallest surface + a margin. */
export const KMIN = -(UNDERSIDE_DEPTH + 2);
export const KMAX = SURFACE_MAX + 3;
export const KN = KMAX - KMIN + 1;

export interface SetOpts {
  glow?: boolean;
  water?: boolean;
  /** Explicit lava pulse phase (otherwise derived from the world position in the shader). */
  phase?: number;
}

/**
 * Dense voxel grid over (column i, layer k, column j). Layer k = 0 is the lowest surface voxel (the surface occupies
 * k ≥ 0, the underside k < 0). Later writes override.
 */
export class VoxelGrid {
  readonly cls = new Uint8Array(COLUMNS * KN * COLUMNS);
  readonly col = new Uint32Array(COLUMNS * KN * COLUMNS);
  /** NaN = default phase. */
  readonly phase = new Float32Array(COLUMNS * KN * COLUMNS).fill(Number.NaN);

  idx(i: number, k: number, j: number) {
    return ((k - KMIN) * COLUMNS + j) * COLUMNS + i;
  }

  inRange(i: number, k: number, j: number) {
    return i >= 0 && i < COLUMNS && j >= 0 && j < COLUMNS && k >= KMIN && k <= KMAX;
  }

  set(i: number, k: number, j: number, color: number, opts: SetOpts = {}) {
    if (!this.inRange(i, k, j)) return;
    const n = this.idx(i, k, j);
    this.cls[n] = opts.glow ? CELL_GLOW : opts.water ? CELL_WATER : CELL_SOLID;
    this.col[n] = color;
    this.phase[n] = opts.phase ?? Number.NaN;
  }

  setIfEmpty(i: number, k: number, j: number, color: number, opts: SetOpts = {}) {
    if (this.inRange(i, k, j) && this.cls[this.idx(i, k, j)] === CELL_EMPTY) this.set(i, k, j, color, opts);
  }

  clear(i: number, k: number, j: number) {
    if (this.inRange(i, k, j)) this.cls[this.idx(i, k, j)] = CELL_EMPTY;
  }

  kind(i: number, k: number, j: number): number {
    return this.inRange(i, k, j) ? this.cls[this.idx(i, k, j)] : CELL_EMPTY;
  }

  /** Solid or glow (i.e. blocks light / hides faces). */
  opaque(i: number, k: number, j: number): boolean {
    const c = this.kind(i, k, j);
    return c === CELL_SOLID || c === CELL_GLOW;
  }

  has(i: number, k: number, j: number) {
    return this.kind(i, k, j) !== CELL_EMPTY;
  }

  color(i: number, k: number, j: number): number {
    return this.col[this.idx(i, k, j)];
  }

  /** Highest occupied layer + 1 of a column (0 when empty above k = 0). */
  top(i: number, j: number): number {
    for (let k = KMAX; k >= 0; k--) if (this.kind(i, k, j) !== CELL_EMPTY) return k + 1;
    return 0;
  }
}

/** Fisher–Yates shuffle with the supplied RNG (returns a new array). */
export function shuffled<T>(arr: readonly T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Chunk-local centre of a (possibly fractional) column. */
export function columnToLocal(i: number, j: number): [number, number] {
  const half = (COLUMNS - 1) / 2;
  return [(i - half) * VOXEL, (j - half) * VOXEL];
}
