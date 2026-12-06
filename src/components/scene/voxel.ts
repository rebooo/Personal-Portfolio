import { COLUMNS, VOXEL } from '../../data/loadChunks';

export type Vec3 = [number, number, number];
export type Rng = () => number;

/** A single rendered voxel in chunk-local space (chunk centred on x/z = 0, y = 0 at the surface base). */
export interface GenVoxel {
  x: number;
  y: number;
  z: number;
  /** Uniform scale relative to a full voxel (bottom-aligned in its cell). */
  s: number;
  color: number;
}

export interface ChunkData {
  solid: GenVoxel[];
  glow: GenVoxel[];
  /** Surface spot (chunk-local) where the prop sits. */
  anchor: Vec3;
  /** Highest point of any voxel (chunk-local y). */
  topY: number;
  /** Base of the beacon light beam, if the biome has one. */
  beam?: Vec3;
  /** Bottom of lava-dripping hanging columns (chunk-local) – ember spawn points. */
  lavaTips: Vec3[];
  /** Tops of lava voxels above the base slab (chunk-local) – rising-ember spawn points. */
  lavaSurface: Vec3[];
}

/** FNV-style string hash -> 32-bit seed. */
export function hashString(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

/** Smooth-ish 2D value noise over the 8×8 column grid, output 0..1. */
export function makeNoise(rng: Rng): (x: number, z: number) => number {
  const L = 6;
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

interface Cell {
  i: number;
  k: number;
  j: number;
  color: number;
  s: number;
  glow: boolean;
}

export interface SetOpts {
  s?: number;
  glow?: boolean;
}

/** Sparse voxel grid keyed by integer (column i, layer k, column j). Later writes override. */
export class VoxelGrid {
  private cells = new Map<string, Cell>();

  private key(i: number, k: number, j: number) {
    return `${i},${k},${j}`;
  }

  set(i: number, k: number, j: number, color: number, opts: SetOpts = {}) {
    this.cells.set(this.key(i, k, j), { i, k, j, color, s: opts.s ?? 1, glow: !!opts.glow });
  }

  setIfEmpty(i: number, k: number, j: number, color: number, opts: SetOpts = {}) {
    if (!this.cells.has(this.key(i, k, j))) this.set(i, k, j, color, opts);
  }

  has(i: number, k: number, j: number) {
    return this.cells.has(this.key(i, k, j));
  }

  toVoxels(): { solid: GenVoxel[]; glow: GenVoxel[]; topY: number } {
    const solid: GenVoxel[] = [];
    const glow: GenVoxel[] = [];
    let topY = 0;
    const half = (COLUMNS - 1) / 2;
    for (const c of this.cells.values()) {
      const v: GenVoxel = {
        x: (c.i - half) * VOXEL,
        y: c.k * VOXEL + (c.s * VOXEL) / 2,
        z: (c.j - half) * VOXEL,
        s: c.s,
        color: c.color,
      };
      topY = Math.max(topY, c.k * VOXEL + c.s * VOXEL);
      (c.glow ? glow : solid).push(v);
    }
    return { solid, glow, topY };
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

export function columnToLocal(i: number, j: number): [number, number] {
  const half = (COLUMNS - 1) / 2;
  return [(i - half) * VOXEL, (j - half) * VOXEL];
}
