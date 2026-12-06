import { COLUMNS as N, VOXEL } from '../../../data/loadChunks';
import { columnToLocal, shuffled } from '../voxel';
import type { BiomeSpec } from './ctx';
import { cellKey } from './ctx';
import { LAVA } from './underside';

const PEAK = 6.5;
const CRATER_R = 2.1;
const POOL_R = 1.15;
const FLOOR_H = 8;
const BASE = 3;
// Stacked strata (the spec's #2e2622 / #3d302a / #4b3c33, lifted a touch so the bands read in daylight).
const BANDS = [0x3a2e28, 0x4a3b33, 0x594a40];
const LIGHT_BAND = 0x75604f;
const ORE = 0xff8a2a;

/** Stacked strata: three dark bands with an occasional lighter layer. */
const strata = (k: number) => (k % 5 === 4 ? LIGHT_BAND : BANDS[k % 3]);
const dist = (i: number, j: number) => Math.hypot(i - PEAK, j - PEAK);

/** Lava stream from the crater rim down the +z slope, over the cliff and the underside; [column i, column j, height]. */
const STREAM: [number, number, number][] = [
  [7, 8, 8],
  [8, 8, 7],
  [8, 9, 6],
  [8, 10, 4],
  [8, 11, BASE],
];
const isStream = (i: number, j: number) => STREAM.some(([a, b]) => a === i && b === j);
const FLOW = 0.75; // pulse-phase step per stream cell: a slow wave travelling downhill

export const mountain: BiomeSpec = {
  anchor: [3, 9],
  keepOut: 1,
  clearingH: BASE,
  grassy: false,
  magma: [2, 3],
  height: (c, i, j) => {
    const f = Math.max(0, 1 - dist(i, j) / 5.4);
    const h = Math.round(BASE + 7.4 * Math.pow(f, 1.05) + (c.noise(i, j) - 0.5) * 1.5);
    return Math.min(11, Math.max(BASE, h));
  },
  shape: (c) => {
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const d = dist(i, j);
        if (d < CRATER_R) c.H[i][j] = FLOOR_H;
        else if (d < 3.3) c.H[i][j] = Math.max(c.H[i][j], FLOOR_H + 2 - Math.round((d - CRATER_R) * 1.3));
      }
    }
    // Carve the stream bed monotonically downhill; banks never sit below the stream.
    for (const [i, j, h] of STREAM) c.H[i][j] = h;
    for (const [i, j, h] of STREAM) {
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= N || b >= N || isStream(a, b) || dist(a, b) < CRATER_R) continue;
          c.H[a][b] = Math.max(c.H[a][b], h);
        }
      }
    }
  },
  top: (_c, _i, _j, h) => strata(h - 1),
  body: (_c, _i, _j, k) => strata(k),
  decorate: (c) => {
    // Crater pool.
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        if (dist(i, j) >= POOL_R) continue;
        const k = c.H[i][j] - 1;
        c.put(i, k, j, c.pick(LAVA), { glow: true, phase: 0 });
        const [x, z] = columnToLocal(i, j);
        c.lavaSurface.push([x, (k + 1) * VOXEL, z]);
      }
    }
    // Stream: surface voxels, then down the cliff face and the underside, ending in a drip.
    STREAM.forEach(([i, j, h], n) => {
      c.put(i, h - 1, j, LAVA[n % 2], { glow: true, phase: -(n + 1) * FLOW });
      const [x, z] = columnToLocal(i, j);
      c.lavaSurface.push([x, h * VOXEL, z]);
    });
    const [ei, ej, eh] = STREAM[STREAM.length - 1];
    const n0 = STREAM.length + 1;
    let step = 0;
    for (let k = eh - 2; k >= -3; k--, step++) c.put(ei, k, ej, LAVA[step % 2], { glow: true, phase: -(n0 + step) * FLOW });
    c.put(ei, -5, ej, LAVA[1], { glow: true, phase: -(n0 + step + 1) * FLOW }); // the drip
    const [dx, dz] = columnToLocal(ei, ej);
    c.lavaTips.push([dx, -5 * VOXEL, dz], [dx, -3 * VOXEL, dz]);

    // Glowing ore accents on exposed cliff faces.
    let placed = 0;
    const cells = shuffled(Array.from({ length: N * N }, (_, n) => [Math.floor(n / N), n % N] as [number, number]), c.rng);
    for (const [i, j] of cells) {
      if (placed >= 7) break;
      const h = c.H[i][j];
      if (h < 5 || isStream(i, j) || dist(i, j) < POOL_R + 0.5 || c.reserved.has(cellKey(i, j))) continue;
      const exposed: number[] = [];
      for (let k = 2; k <= h - 2; k++) {
        const open = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([di, dj]) => i + di >= 0 && j + dj >= 0 && i + di < N && j + dj < N && c.H[i + di][j + dj] <= k);
        if (open && c.grid.kind(i, k, j) === 1) exposed.push(k);
      }
      if (exposed.length === 0) continue;
      c.put(i, c.pick(exposed), j, ORE, { glow: true });
      placed++;
    }
  },
};
