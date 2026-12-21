import type { Prop } from '../../../types/chunk';
import { COLUMNS as N, VOXEL, type Landing } from '../../../data/loadChunks';
import {
  columnToLocal,
  type DecorBox,
  type Feature,
  type GlowSprite,
  type Rng,
  type SetOpts,
  type Vec3,
  type VoxelGrid,
} from '../voxel';
import type { Shape, ShapeStyle } from './shape';

export interface Rect {
  i0: number;
  j0: number;
  /** Extent along i / j in columns. */
  w: number;
  d: number;
}

export interface ClaimOpts {
  /** Min distance (columns) of every cell from the island rim; relaxed step by step when nothing fits. */
  margin?: number;
  /** …but never below this (default 0). */
  floor?: number;
  /** Score of a rectangle by its centre column: higher is better (random tie-breaking is added). */
  prefer?: (ci: number, cj: number) => number;
  /** Extra reserved ring (columns) around the rectangle. */
  apron?: number;
  /**
   * Ring (columns) around the rectangle that must ALSO be free of structures and landing forecourts – for claims
   * that build outside their own rectangle (the pond's raised shore), so they never wall off a path or a clearing.
   */
  clear?: number;
  /** Flatten the rectangle to this height (voxels); default = the median of the existing heights. */
  h?: number;
  /** Paths may not cross the rectangle (default true). */
  solid?: boolean;
  /** Dev-only: warn with this name when nothing fits. */
  name?: string;
}

/** Everything a biome needs while generating one chunk (chunk-local space; deterministic per chunk id). */
export interface Ctx {
  id: string;
  rng: Rng;
  noise: (x: number, z: number) => number;
  grid: VoxelGrid;
  shape: Shape;
  landings: Landing[];
  /** Surface height (voxels above k = 0) of every column (0 outside the island) – kept current by whoever raises / lowers terrain. */
  H: number[][];
  decor: DecorBox[];
  glowDecor: DecorBox[];
  sprites: GlowSprite[];
  flora: DecorBox[];
  floraSway: [number, number][];
  features: Feature[];
  /** Rising-ember spawn points (tops of surface lava, chunk-local). */
  lavaSurface: Vec3[];
  /** Falling-ember spawn points (bottoms of lava drips / magma, chunk-local). */
  lavaTips: Vec3[];
  /** The `prop` field of the chunk (biomes avoid duplicating it). */
  prop?: Prop;
  /** Column (possibly fractional) where the prop stands – set by the biome's `plan` through `setAnchor`. */
  anchor: [number, number];
  keepOut: number;
  /** Cells decorations must avoid (landing pads, paths, structures, ponds, props …). */
  reserved: Set<string>;
  /** Cells paths may not cross (structure footprints). */
  solid: Set<string>;
  /** Cells structures may never claim (the clear forecourt in front of every bridge landing). */
  noBuild: Set<string>;
  /** Winding paths (cell lists, landing → anchor); path cells are 1 voxel lower than their surroundings. */
  paths: [number, number][][];
  pathSet: Set<string>;
  /** Per-cell top-colour overrides (paths, plazas). */
  topOverride: Map<string, number>;
  /** Scratch space shared between a biome's `plan` / `relief` / `decorate` hooks. */
  state: Record<string, unknown>;
  /** Jittered colour. */
  j: (color: number, amt?: number) => number;
  pick: <T>(arr: readonly T[]) => T;
  /** Like `pick`, but neighbours agree: soft patches of each tone instead of a checkerboard. */
  drift: <T>(arr: readonly T[], i: number, j: number) => T;
  inside: (i: number, j: number) => boolean;
  /** Distance of an island column to the rim (1 = boundary column, 0 outside). */
  rim: (i: number, j: number) => number;
  blocked: (i: number, j: number) => boolean;
  /** Write a voxel. */
  put: (i: number, k: number, j: number, color: number, opts?: SetOpts) => void;
  /** Chunk-local position of the centre of a column's top surface. */
  surf: (i: number, j: number) => Vec3;
  box: (p: Vec3, s: Vec3 | number, c: number, rotY?: number, rotX?: number, rotZ?: number) => void;
  /** Emissive box (unlit). */
  lit: (p: Vec3, s: Vec3 | number, c: number, rotY?: number, rotX?: number, rotZ?: number) => void;
  /** Soft additive glow sprite. */
  glow: (p: Vec3, color: number, size: number, mode?: 0 | 1 | 2, day?: number) => void;
  /** A tuft of grass, or a flower with a head of colour `bloom`, rooted at `p`; it leans with the wind. */
  sprig: (p: Vec3, h: number, green: number, bloom?: number) => void;
  reserve: (i: number, j: number) => void;
  reserveRect: (i0: number, i1: number, j0: number, j1: number) => void;
  /** Set the heights of a rectangle of columns (island columns only). */
  flat: (i0: number, i1: number, j0: number, j1: number, h: number) => void;
  setAnchor: (i: number, j: number) => void;
  /** Find, flatten and reserve a free w × d rectangle of island columns (null when nothing fits). */
  claim: (w: number, d: number, o?: ClaimOpts) => Rect | null;
  /** Winding 1-wide path between two columns (A* over a seeded cost field); the cells are recessed by 1 voxel. */
  route: (from: [number, number], to: [number, number], paint?: number[], startH?: number) => [number, number][];
  /** Raise a rounded hill / plateau (+1 ring, +2 core when `h` = 2) on free island columns. */
  hill: (ci: number, cj: number, r: number, h: 1 | 2, top?: number[]) => void;
  /** Free island columns (not blocked, rim distance ≥ margin), shuffled. */
  freeCells: (margin?: number, ok?: (i: number, j: number) => boolean) => [number, number][];
  /** Up to `count` free columns, spaced by `minDist` (Chebyshev). */
  scatter: (count: number, minDist: number, margin?: number, ok?: (i: number, j: number) => boolean, prefer?: (i: number, j: number) => number) => [number, number][];
}

export interface BiomeSpec {
  /** Footprint mask character. */
  shape: ShapeStyle;
  /** Decorations keep this Chebyshev distance from the anchor. */
  keepOut: number;
  /** Height (voxels) of the flat clearing around the anchor. */
  clearingH: number;
  /** Grassy biomes grow green vines, the rest brown roots. */
  grassy: boolean;
  /** [min, max] magma pockets on the underside. */
  magma: [number, number];
  /** Path surface colours (mixed). */
  path: number[];
  /** Base surface height (voxels) of an island column. */
  height: (c: Ctx, i: number, j: number) => number;
  /** Claim structures + the prop clearing (must call `setAnchor`). Runs after the landing pads exist, before paths are routed. */
  /** Extra routes to wind: from, to, and optionally the height (voxels) the route steps off from, like a landing. */
  plan: (c: Ctx) => [[number, number], [number, number], number?][] | void;
  /** Hills, plateaus, terraces: runs after the paths exist (they avoid them). */
  relief?: (c: Ctx) => void;
  top: (c: Ctx, i: number, j: number, h: number) => number;
  body: (c: Ctx, i: number, j: number, k: number, h: number) => number;
  /** Place trees, structures and features. Runs after terrain + underside exist. */
  decorate: (c: Ctx) => void;
}

export const inRange = (n: number) => n >= 0 && n < N;
export const cellKey = (i: number, j: number) => `${i},${j}`;

/** Min-heap on [priority, value] pairs (path finding). */
class Heap {
  private a: [number, number][] = [];
  get size() {
    return this.a.length;
  }
  push(p: number, v: number) {
    const a = this.a;
    a.push([p, v]);
    let i = a.length - 1;
    while (i > 0) {
      const q = (i - 1) >> 1;
      if (a[q][0] <= a[i][0]) break;
      [a[q], a[i]] = [a[i], a[q]];
      i = q;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0][1];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

export interface BaseParts {
  id: string;
  rng: Rng;
  noise: (x: number, z: number) => number;
  grid: VoxelGrid;
  shape: Shape;
  landings: Landing[];
  H: number[][];
  prop?: Prop;
  keepOut: number;
}

/** Builds the shared context (helpers close over the chunk's own state; every random choice is seeded by the chunk id). */
export function createCtx(p: BaseParts): Ctx {
  const { rng, grid, shape, H } = p;
  const decor: DecorBox[] = [];
  const glowDecor: DecorBox[] = [];
  const sprites: GlowSprite[] = [];
  const reserved = new Set<string>();
  const solid = new Set<string>();
  const noBuild = new Set<string>();
  const pathSet = new Set<string>();
  const paths: [number, number][][] = [];
  const topOverride = new Map<string, number>();
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N && shape.mask[i + j * N] === 1;
  const rim = (i: number, j: number) => (inside(i, j) ? shape.dist[i + j * N] : 0);
  // Seeded per-cell cost noise: makes the A* paths wind instead of running straight.
  const costNoise = Float32Array.from({ length: N * N }, () => rng());

  const c: Ctx = {
    id: p.id,
    rng,
    noise: p.noise,
    grid,
    shape,
    landings: p.landings,
    H,
    decor,
    glowDecor,
    sprites,
    flora: [],
    floraSway: [],
    features: [],
    lavaSurface: [],
    lavaTips: [],
    prop: p.prop,
    anchor: [shape.cx, shape.cz],
    keepOut: p.keepOut,
    reserved,
    solid,
    noBuild,
    paths,
    pathSet,
    topOverride,
    state: {},
    j: (color, amt = 0.06) => {
      const f = 1 - amt + rng() * amt * 2;
      const ch = (s: number) => Math.min(255, Math.max(0, Math.round(((color >> s) & 255) * f)));
      return (ch(16) << 16) | (ch(8) << 8) | ch(0);
    },
    pick: (arr) => arr[Math.floor(rng() * arr.length)],
    drift: (arr, i, j) => {
      const v = p.noise(i * 0.85 + 1.5, j * 0.85 + 0.5) * 0.8 + p.noise(j * 0.5 + 3, i * 0.5 + 2) * 0.35 - 0.08;
      return arr[Math.min(arr.length - 1, Math.max(0, Math.floor(v * arr.length)))];
    },
    inside,
    rim,
    blocked: (i, j) => {
      if (!inside(i, j)) return true;
      const [ai, aj] = c.anchor;
      return Math.max(Math.abs(i - ai), Math.abs(j - aj)) <= c.keepOut || reserved.has(cellKey(i, j));
    },
    put: (i, k, j, color, opts) => grid.set(i, k, j, color, opts),
    surf: (i, j): Vec3 => {
      const [x, z] = columnToLocal(i, j);
      return [x, H[Math.round(i)][Math.round(j)] * VOXEL, z];
    },
    box: (pos, s, color, rotY, rotX, rotZ) => {
      decor.push({ p: pos, s: typeof s === 'number' ? [s, s, s] : s, c: color, rotY, rotX, rotZ });
    },
    lit: (pos, s, color, rotY, rotX, rotZ) => {
      glowDecor.push({ p: pos, s: typeof s === 'number' ? [s, s, s] : s, c: color, rotY, rotX, rotZ });
    },
    glow: (pos, color, size, mode = 0, day = 0.22) => {
      sprites.push({ p: pos, color, size, mode, day, phase: rng() * 6.283 });
    },
    sprig: ([x, y, z], h, green, bloom) => {
      const phase = x * 1.1 + z * 0.7;
      const add = (b: DecorBox, reach: number) => {
        c.flora.push(b);
        c.floraSway.push([reach, phase]);
      };
      if (bloom === undefined) {
        for (const [dx, dz, k] of [[0, 0, 1], [0.07, 0.03, 0.72], [-0.06, 0.05, 0.6]]) {
          add({ p: [x + dx, y + (h * k) / 2, z + dz], s: [0.05, h * k, 0.05], c: green }, h * k * 0.4);
        }
        return;
      }
      add({ p: [x, y + h / 2, z], s: [0.04, h, 0.04], c: green }, h * 0.4);
      add({ p: [x, y + h + 0.03, z], s: [0.14, 0.09, 0.14], c: bloom }, h * 0.8);
      add({ p: [x, y + h + 0.085, z], s: [0.06, 0.03, 0.06], c: 0xffe9a0 }, h * 0.8);
    },
    reserve: (i, j) => reserved.add(cellKey(i, j)),
    reserveRect: (i0, i1, j0, j1) => {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) reserved.add(cellKey(i, j));
    },
    flat: (i0, i1, j0, j1, h) => {
      for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
        for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) if (inside(i, j)) H[i][j] = h;
      }
    },
    setAnchor: (i, j) => {
      c.anchor = [i, j];
    },

    claim: (w, d, o = {}) => {
      const want = o.margin ?? 2;
      for (let margin = want; margin >= (o.floor ?? 0); margin--) {
        let best: Rect | null = null;
        let bestScore = -Infinity;
        for (let j0 = 0; j0 + d <= N; j0++) {
          for (let i0 = 0; i0 + w <= N; i0++) {
            let ok = true;
            for (let j = j0; j < j0 + d && ok; j++) {
              for (let i = i0; i < i0 + w; i++) {
                if (!inside(i, j) || rim(i, j) < margin || noBuild.has(cellKey(i, j)) || solid.has(cellKey(i, j))) {
                  ok = false;
                  break;
                }
              }
            }
            const cl = o.clear ?? 0;
            for (let j = j0 - cl; j < j0 + d + cl && ok && cl > 0; j++) {
              for (let i = i0 - cl; i < i0 + w + cl; i++) {
                if (inside(i, j) && (noBuild.has(cellKey(i, j)) || solid.has(cellKey(i, j)))) {
                  ok = false;
                  break;
                }
              }
            }
            if (!ok) continue;
            const score = (o.prefer ? o.prefer(i0 + (w - 1) / 2, j0 + (d - 1) / 2) : 0) + rng() * 0.8;
            if (score > bestScore) {
              bestScore = score;
              best = { i0, j0, w, d };
            }
          }
        }
        if (!best) continue;
        const r = best;
        let h = o.h;
        if (h === undefined) {
          const hs: number[] = [];
          for (let j = r.j0; j < r.j0 + r.d; j++) for (let i = r.i0; i < r.i0 + r.w; i++) hs.push(H[i][j]);
          hs.sort((a, b) => a - b);
          h = hs[Math.floor(hs.length / 2)];
        }
        const ap = o.apron ?? 1;
        for (let j = r.j0 - ap; j < r.j0 + r.d + ap; j++) {
          for (let i = r.i0 - ap; i < r.i0 + r.w + ap; i++) {
            if (!inside(i, j)) continue;
            reserved.add(cellKey(i, j));
            const inRect = i >= r.i0 && i < r.i0 + r.w && j >= r.j0 && j < r.j0 + r.d;
            if (inRect) {
              H[i][j] = h;
              if (o.solid !== false) solid.add(cellKey(i, j));
            }
          }
        }
        return r;
      }
      if (import.meta.env.DEV && o.name) console.warn(`[biomes] chunk "${p.id}": no room for ${o.name} (${w}×${d})`);
      return null;
    },

    route: (from, to, paint, startH) => {
      const key = (i: number, j: number) => i + j * N;
      const start = key(from[0], from[1]);
      const goal = key(to[0], to[1]);
      // The goal usually sits inside a solid claim (the prop clearing): reaching any cell of that clearing counts as
      // arrival, otherwise its solid neighbours would wall the goal off and no path could ever reach it.
      const goals = new Set([goal]);
      if (solid.has(cellKey(to[0], to[1]))) {
        const stack = [goal];
        while (stack.length) {
          const k = stack.pop()!;
          const i = k % N;
          const j = (k - i) / N;
          for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
            const q = key(a, b);
            if (!inside(a, b) || goals.has(q) || !solid.has(cellKey(a, b))) continue;
            // Only the clearing itself: same height, close to the anchor (never a neighbouring raised shore or wall).
            if (H[a][b] !== H[to[0]][to[1]] || Math.max(Math.abs(a - to[0]), Math.abs(b - to[1])) > 2) continue;
            goals.add(q);
            stack.push(q);
          }
        }
      }
      const dist = new Float32Array(N * N).fill(Infinity);
      const prev = new Int32Array(N * N).fill(-1);
      const heap = new Heap();
      dist[start] = 0;
      heap.push(0, start);
      let reached = -1;
      while (heap.size) {
        const k = heap.pop();
        if (goals.has(k)) {
          reached = k;
          break;
        }
        const i = k % N;
        const j = (k - i) / N;
        const dk = dist[k];
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const a = i + di;
          const b = j + dj;
          if (!inside(a, b)) continue;
          const q = key(a, b);
          const ck = cellKey(a, b);
          if (!goals.has(q) && solid.has(ck)) continue;
          let cost = 1 + costNoise[q] * 1.9 + (rim(a, b) < 2 ? 1.6 : 0) + (reserved.has(ck) && !pathSet.has(ck) ? 1.1 : 0) - (pathSet.has(ck) ? 0.7 : 0);
          cost = Math.max(0.3, cost);
          const nd = dk + cost;
          if (nd < dist[q]) {
            dist[q] = nd;
            prev[q] = k;
            heap.push(nd + (Math.abs(a - to[0]) + Math.abs(b - to[1])) * 0.9, q);
          }
        }
      }
      if (reached < 0) return [];
      const cells: [number, number][] = [];
      for (let k = reached; k !== -1; k = prev[k]) cells.push([k % N, Math.floor(k / N)]);
      cells.reverse();
      // Recess: 1 voxel under the surroundings, but never a step of more than 1 between neighbours along the path.
      const out = cells.filter(([i, j]) => !solid.has(cellKey(i, j)) || (i === from[0] && j === from[1]));
      const hs = out.map(([i, j]) => (pathSet.has(cellKey(i, j)) ? H[i][j] : Math.max(2, H[i][j] - 1)));
      const endH = H[to[0]][to[1]];
      const clamp1 = (v: number, ref: number) => Math.min(ref + 1, Math.max(ref - 1, v));
      for (let pass = 0; pass < 2; pass++) {
        let prev = startH ?? hs[0];
        for (let n = 0; n < hs.length; n++) prev = hs[n] = clamp1(hs[n], prev);
        prev = endH;
        for (let n = hs.length - 1; n >= 0; n--) prev = hs[n] = clamp1(hs[n], prev);
      }
      out.forEach(([i, j], n) => {
        const ck = cellKey(i, j);
        if (!pathSet.has(ck)) H[i][j] = hs[n];
        pathSet.add(ck);
        reserved.add(ck);
        if (paint && paint.length) topOverride.set(ck, paint[(i * 7 + j * 13) % paint.length]);
      });
      paths.push(out);
      return out;
    },

    hill: (ci, cj, r, h, top) => {
      for (let j = Math.floor(cj - r - 1); j <= Math.ceil(cj + r + 1); j++) {
        for (let i = Math.floor(ci - r - 1); i <= Math.ceil(ci + r + 1); i++) {
          if (!inside(i, j) || rim(i, j) < 2 || reserved.has(cellKey(i, j)) || solid.has(cellKey(i, j))) continue;
          const dd = Math.hypot(i - ci, j - cj) + (costNoise[i + j * N] - 0.5) * 1.1;
          if (dd > r) continue;
          const add = h === 2 && dd <= r * 0.55 ? 2 : 1;
          H[i][j] += add;
          if (top && top.length) topOverride.set(cellKey(i, j), top[(i + j * 3) % top.length]);
        }
      }
    },

    freeCells: (margin = 1, ok) => {
      const out: [number, number][] = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (!c.blocked(i, j) && rim(i, j) >= margin && (!ok || ok(i, j))) out.push([i, j]);
      for (let n = out.length - 1; n > 0; n--) {
        const m = Math.floor(rng() * (n + 1));
        [out[n], out[m]] = [out[m], out[n]];
      }
      return out;
    },

    scatter: (count, minDist, margin = 1, ok, prefer) => {
      let cells = c.freeCells(margin, ok);
      if (prefer) cells = cells.map((q) => ({ q, s: prefer(q[0], q[1]) + rng() * 0.8 })).sort((a, b) => b.s - a.s).map((e) => e.q);
      const out: [number, number][] = [];
      for (const [i, j] of cells) {
        if (out.length >= count) break;
        if (out.some(([a, b]) => Math.max(Math.abs(a - i), Math.abs(b - j)) < minDist)) continue;
        out.push([i, j]);
      }
      return out;
    },
  };
  return c;
}
