import { COLUMNS as N, chunkLandings, landingCells } from '../../../data/loadChunks';
import { mulberry32, hashString } from '../voxel';

/** Per-biome character of the footprint mask. */
export interface ShapeStyle {
  /** Nominal radius in columns before the rim is carved. */
  radius?: number;
  /** Superellipse exponent: 2 = ellipse (round), 3+ = squarer. */
  n: number;
  /** Angular noise amplitude multiplier (1 = default; mountains are jagged). */
  amp: number;
  /** Extra high-frequency angular noise (jagged cliffs). */
  jag: number;
  /** Discs added at the rim (jutting lobes) / removed from it (bites). */
  lobes: number;
  bites: number;
  /** A rectangular terrace jutting out of one side (workshop). */
  terrace?: boolean;
}

export interface Shape {
  /** 1 = island column; index i + j * N. */
  mask: Uint8Array;
  /** Approximate distance (columns) from each island column to the nearest outside cell: 1 on the boundary, 0 outside. */
  dist: Float32Array;
  /** Centroid of the island columns. */
  cx: number;
  cz: number;
  maxDist: number;
  /** Cells that must stay land (landing pads + their peninsula strips). */
  pinned: Uint8Array;
}

const idx = (i: number, j: number) => i + j * N;
const inGrid = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N;
const N4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Chamfer distance transform (1 on the boundary cells); everything outside the grid counts as outside. */
export function distanceField(mask: Uint8Array): { dist: Float32Array; max: number } {
  const W = N + 2;
  const INF = 1e6;
  const d = new Float32Array(W * W);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) d[(j + 1) * W + i + 1] = mask[idx(i, j)] ? INF : 0;
  const D = Math.SQRT2;
  for (let j = 1; j <= N; j++) {
    for (let i = 1; i <= N; i++) {
      const k = j * W + i;
      if (d[k] === 0) continue;
      d[k] = Math.min(d[k], d[k - 1] + 1, d[k - W] + 1, d[k - W - 1] + D, d[k - W + 1] + D);
    }
  }
  for (let j = N; j >= 1; j--) {
    for (let i = N; i >= 1; i--) {
      const k = j * W + i;
      if (d[k] === 0) continue;
      d[k] = Math.min(d[k], d[k + 1] + 1, d[k + W] + 1, d[k + W + 1] + D, d[k + W - 1] + D);
    }
  }
  const out = new Float32Array(N * N);
  let max = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const v = d[(j + 1) * W + i + 1];
      out[idx(i, j)] = v;
      if (v > max) max = v;
    }
  }
  return { dist: out, max };
}

/** Connected components (4-neighbour) of the mask; returns the cells of the largest one as a new mask. */
function largestComponent(mask: Uint8Array): Uint8Array {
  const seen = new Uint8Array(N * N);
  let best: number[] = [];
  for (let s = 0; s < N * N; s++) {
    if (!mask[s] || seen[s]) continue;
    const comp: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      comp.push(k);
      const i = k % N;
      const j = (k - i) / N;
      for (const [di, dj] of N4) {
        const a = i + di;
        const b = j + dj;
        if (!inGrid(a, b)) continue;
        const q = idx(a, b);
        if (mask[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (comp.length > best.length) best = comp;
  }
  const out = new Uint8Array(N * N);
  for (const k of best) out[k] = 1;
  return out;
}

const disc = (mask: Uint8Array, ci: number, cj: number, r: number, v: 0 | 1) => {
  for (let j = Math.floor(cj - r); j <= Math.ceil(cj + r); j++) {
    for (let i = Math.floor(ci - r); i <= Math.ceil(ci + r); i++) {
      if (inGrid(i, j) && Math.hypot(i - ci, j - cj) <= r) mask[idx(i, j)] = v;
    }
  }
};

/**
 * Organic footprint of one chunk, deterministic from the chunk id: a noise-perturbed superellipse with a per-angle
 * radius of base × (0.72–1.0) + angular noise, a random centre offset, jutting lobes, bites and carved corners; then
 * landing pads (with a short peninsula towards the landing if the rim is too far away) are pinned, spikes / pinholes
 * are smoothed and only the largest connected component is kept.
 */
export function buildShape(id: string, style: ShapeStyle): Shape {
  const rng = mulberry32(hashString(`${id}|mask`));
  const half = (N - 1) / 2;
  const cx = half + (rng() * 2 - 1) * 1.0;
  const cz = half + (rng() * 2 - 1) * 1.0;
  const R0 = style.radius ?? 7.2;
  const ax = R0 * (0.92 + rng() * 0.14);
  const az = R0 * (0.92 + rng() * 0.14);
  const ph = Array.from({ length: 6 }, () => rng() * Math.PI * 2);
  const w1 = 0.5 + rng() * 0.5;
  const mask = new Uint8Array(N * N);

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = (i - cx) / ax;
      const v = (j - cz) / az;
      const th = Math.atan2(v, u);
      const m = Math.pow(Math.pow(Math.abs(u), style.n) + Math.pow(Math.abs(v), style.n), 1 / style.n);
      // 0.72 … 1.0 base radius per angle + 2–3 octaves of angular noise.
      const base = 0.7 + 0.3 * (0.5 + 0.5 * (w1 * Math.sin(th + ph[0]) + (1 - w1) * Math.sin(2 * th + ph[1])));
      const octaves =
        style.amp * (0.11 * Math.sin(3 * th + ph[2]) + 0.08 * Math.sin(5 * th + ph[3]) + 0.055 * Math.sin(8 * th + ph[4])) +
        style.jag * (0.09 * Math.sin(11 * th + ph[5]) + 0.06 * Math.sin(17 * th + ph[0] * 2));
      if (m <= base + octaves) mask[idx(i, j)] = 1;
    }
  }
  // Jutting lobes and bites on the rim.
  for (let n = 0; n < style.lobes; n++) {
    const a = rng() * Math.PI * 2;
    const r = (0.66 + rng() * 0.16) * R0;
    disc(mask, cx + Math.cos(a) * r, cz + Math.sin(a) * r, 1.7 + rng() * 1.0, 1);
  }
  for (let n = 0; n < style.bites; n++) {
    const a = rng() * Math.PI * 2;
    const r = (0.85 + rng() * 0.15) * R0;
    disc(mask, cx + Math.cos(a) * r, cz + Math.sin(a) * r, 1.3 + rng() * 0.9, 0);
  }
  if (style.terrace) {
    const side = Math.floor(rng() * 4);
    const len = 4 + Math.floor(rng() * 2);
    const start = 3 + Math.floor(rng() * (N - 6 - len));
    const depth = 3;
    for (let t = 0; t < len; t++) {
      for (let d = 0; d < depth; d++) {
        const [i, j] = side === 0 ? [N - 1 - d, start + t] : side === 1 ? [d, start + t] : side === 2 ? [start + t, N - 1 - d] : [start + t, d];
        if (inGrid(i, j)) mask[idx(i, j)] = 1;
      }
    }
  }
  disc(mask, cx, cz, 2.6, 1); // solid core
  // Carve the corners.
  for (const [ci, cj] of [
    [0, 0],
    [N - 1, 0],
    [0, N - 1],
    [N - 1, N - 1],
  ]) {
    const cut = 3 + Math.floor(rng() * 3);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (Math.abs(i - ci) + Math.abs(j - cj) < cut) mask[idx(i, j)] = 0;
  }

  // Landing pads + a peninsula strip (4 wide) inward from each pad until it meets the existing island.
  const pinned = new Uint8Array(N * N);
  const original = mask.slice();
  const landings = chunkLandings(id);
  for (const l of landings) {
    for (const [i, j] of landingCells(l.side, l.a)) {
      mask[idx(i, j)] = 1;
      pinned[idx(i, j)] = 1;
    }
    for (let d = 0; d < N; d++) {
      let allIn = true;
      for (let w = l.a - 1; w <= l.a + 2; w++) {
        const [i, j] = l.side === 'E' ? [N - 1 - d, w] : l.side === 'W' ? [d, w] : l.side === 'S' ? [w, N - 1 - d] : [w, d];
        if (!inGrid(i, j)) continue;
        if (!original[idx(i, j)]) allIn = false;
        // The strip is only needed while the island is missing; it never shrinks existing land.
        if (d <= 5 || !original[idx(i, j)]) {
          mask[idx(i, j)] = 1;
          if (d < 4) pinned[idx(i, j)] = 1;
        }
      }
      if (d >= 3 && allIn) break;
    }
  }

  // Smooth: no 1-cell spikes, no pinholes (never touching pinned cells).
  for (let pass = 0; pass < 2; pass++) {
    const next = mask.slice();
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = idx(i, j);
        if (pinned[k]) continue;
        let n4 = 0;
        for (const [di, dj] of N4) if (inGrid(i + di, j + dj) && mask[idx(i + di, j + dj)]) n4++;
        if (mask[k] && n4 <= 1) next[k] = 0;
        else if (!mask[k] && n4 >= 3) next[k] = 1;
      }
    }
    mask.set(next);
  }

  let keep = largestComponent(mask);
  // Safety net: a pad outside the main body (cannot normally happen) gets a straight corridor to the centre.
  for (const l of landings) {
    const [pi, pj] = landingCells(l.side, l.a)[landingCells(l.side, l.a).length - 1];
    if (keep[idx(pi, pj)]) continue;
    const steps = 24;
    for (let s = 0; s <= steps; s++) {
      const i = Math.round(pi + ((cx - pi) * s) / steps);
      const j = Math.round(pj + ((cz - pj) * s) / steps);
      for (const [di, dj] of [[0, 0], ...N4] as [number, number][]) if (inGrid(i + di, j + dj)) mask[idx(i + di, j + dj)] = 1;
    }
    keep = largestComponent(mask);
  }

  const { dist, max } = distanceField(keep);
  let sx = 0;
  let sz = 0;
  let cnt = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (keep[idx(i, j)]) {
        sx += i;
        sz += j;
        cnt++;
      }
    }
  }
  return { mask: keep, dist, cx: cnt ? sx / cnt : half, cz: cnt ? sz / cnt : half, maxDist: max, pinned };
}
