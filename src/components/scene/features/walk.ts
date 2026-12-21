import { COLUMNS as N, VOXEL } from '../../../data/loadChunks';
import { CELL_EMPTY, columnToLocal, type ChunkData } from '../voxel';

/**
 * Where feet can go on an island, worked out from the island itself. Shared by the owner's character (Resident) and
 * the post-runner (Runner).
 */
export type Pt = [number, number];

/** Decorations no bigger than this (flowers, pebbles) can be walked over. */
const STEP_OVER = 0.21;
/** Clear head room (voxel layers) required above a walkable column. */
const HEADROOM = 3;
/** Decorations whose underside is higher than this above a column's ground do not block it. */
const HEAD_CLEAR = 0.75;
/** Boxes this thin (door steps, rugs) are walked over. */
const FLAT = 0.06;
/** Body radius kept clear of decorations. */
const BODY_R = 0.1;

const HALF = (N - 1) / 2;
export const cellOf = (x: number, z: number) => {
  const i = Math.round(x / VOXEL + HALF);
  const j = Math.round(z / VOXEL + HALF);
  return i >= 0 && j >= 0 && i < N && j < N ? i + j * N : -1;
};
export const centre = (cell: number): Pt => columnToLocal(cell % N, Math.floor(cell / N));
export const yawTo = (from: Pt, to: Pt) => Math.atan2(to[0] - from[0], to[1] - from[1]);

const DIRS: Pt[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

export interface Grid {
  /** 1 = the character can stand at this column's centre. */
  ok: Uint8Array;
  /** 1 = the straight step from column n towards DIRS[d] is clear (index n * 8 + d). */
  edge: Uint8Array;
  heights: Uint8Array;
  /** True when every sample along the polyline keeps the body clear of decorations. */
  clear: (pts: Pt[]) => boolean;
}

export function walkGrid(data: ChunkData): Grid {
  const { heights } = data;
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N && data.mask[i + j * N] === 1;
  // Column test: a real surface, empty head room, and not on the very rim.
  const column = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!inside(i, j) || !inside(i + 1, j) || !inside(i - 1, j) || !inside(i, j + 1) || !inside(i, j - 1)) continue;
      const h = heights[i + j * N];
      let clear = h > 0 && data.grid.kind(i, h - 1, j) !== CELL_EMPTY;
      for (let k = h; k < h + HEADROOM && clear; k++) clear = data.grid.kind(i, k, j) === CELL_EMPTY;
      column[i + j * N] = clear ? 1 : 0;
    }
  }
  // Decorations taller than a flower (and not flat like a door step) are obstacles, grown by the body radius.
  const obs: { x0: number; x1: number; z0: number; z1: number; bottom: number }[] = [];
  for (const bx of [...data.decor, ...data.glowDecor]) {
    if (Math.max(bx.s[0], bx.s[1], bx.s[2]) <= STEP_OVER || bx.s[1] <= FLAT) continue;
    const c = Math.abs(Math.cos(bx.rotY ?? 0));
    const s = Math.abs(Math.sin(bx.rotY ?? 0));
    const hx = (c * bx.s[0] + s * bx.s[2]) / 2 + BODY_R;
    const hz = (s * bx.s[0] + c * bx.s[2]) / 2 + BODY_R;
    obs.push({ x0: bx.p[0] - hx, x1: bx.p[0] + hx, z0: bx.p[2] - hz, z1: bx.p[2] + hz, bottom: bx.p[1] - bx.s[1] / 2 });
  }
  const free = (x: number, z: number) => {
    const n = cellOf(x, z);
    if (n < 0 || !column[n]) return false;
    // Eaves and canopies above head height do not block.
    const top = heights[n] * VOXEL + HEAD_CLEAR;
    return !obs.some((o) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && o.bottom < top);
  };
  const ok = new Uint8Array(N * N);
  for (let n = 0; n < N * N; n++) ok[n] = column[n] && free(...centre(n)) ? 1 : 0;
  const segClear = (a: Pt, b: Pt) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.06);
    for (let t = 1; t < steps; t++) if (!free(a[0] + ((b[0] - a[0]) * t) / steps, a[1] + ((b[1] - a[1]) * t) / steps)) return false;
    return true;
  };
  const edge = new Uint8Array(N * N * 8);
  for (let n = 0; n < N * N; n++) {
    if (!ok[n]) continue;
    const i = n % N;
    const j = (n - i) / N;
    DIRS.forEach(([di, dj], d) => {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= N || b >= N) return;
      const v = a + b * N;
      if (!ok[v] || Math.abs(heights[v] - heights[n]) > 1) return;
      // Diagonals only across a clear corner of equal-ish ground.
      if (di && dj && (!column[a + j * N] || !column[i + b * N])) return;
      if (segClear(centre(n), centre(v))) edge[n * 8 + d] = 1;
    });
  }
  const clear = (pts: Pt[]) => pts.every((p, n) => n === 0 || segClear(pts[n - 1], p));
  return { ok, edge, heights, clear };
}

/** Shortest routes from `from` on the walk grid (8-neighbour, tiny Dijkstra over 196 columns). */
export function routesFrom(g: Grid, from: number) {
  const dist = new Float32Array(N * N).fill(Infinity);
  const prev = new Int32Array(N * N).fill(-1);
  const done = new Uint8Array(N * N);
  dist[from] = 0;
  for (;;) {
    let u = -1;
    for (let n = 0; n < N * N; n++) if (!done[n] && dist[n] < Infinity && (u < 0 || dist[n] < dist[u])) u = n;
    if (u < 0) break;
    done[u] = 1;
    DIRS.forEach(([di, dj], d) => {
      if (!g.edge[u * 8 + d]) return;
      const v = u + di + dj * N;
      const nd = dist[u] + (di && dj ? Math.SQRT2 : 1);
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
      }
    });
  }
  return {
    reachable: (to: number) => dist[to] < Infinity,
    path: (to: number): Pt[] => {
      const cells: number[] = [];
      for (let n = to; n !== -1; n = prev[n]) cells.push(n);
      return cells.reverse().map(centre);
    },
  };
}

/** One pass of corner cutting: the walk rounds its turns (kept only where it stays clear, see `Routine.route`). */
export function chaikin(pts: Pt[]): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [pts[0]];
  for (let n = 1; n < pts.length - 1; n++) {
    const [a, c, d] = [pts[n - 1], pts[n], pts[n + 1]];
    out.push([c[0] + (a[0] - c[0]) * 0.25, c[1] + (a[1] - c[1]) * 0.25], [c[0] + (d[0] - c[0]) * 0.25, c[1] + (d[1] - c[1]) * 0.25]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

