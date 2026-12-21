import { COLUMNS as N, VOXEL } from '../../../data/loadChunks';
import { columnToLocal, shuffled } from '../voxel';
import type { BiomeSpec, Ctx, Rect } from './ctx';
import { cellKey } from './ctx';
import { rock, spot } from './decor';
import { LAVA } from './underside';

const BASE = 3;
const POOL_H = 6;
const RIM_H = 7;
// Stacked strata (the spec's #2e2622 / #3d302a / #4b3c33, lifted a touch so the bands read in daylight).
const BANDS = [0x4d4360, 0x5d5272, 0x6f6286];
const LIGHT_BAND = 0xb08492;
const BASALT = [0x39314c, 0x433353, 0x544362];
const PATH = [0x7d6c78, 0x72626f, 0x887783, 0x6b5b69];
const FLOW = 0.75; // pulse-phase step per stream cell: a slow wave travelling downhill

/** Stacked strata: three dark bands with an occasional lighter layer. */
const strata = (k: number) => (k % 5 === 4 ? LIGHT_BAND : BANDS[k % 3]);

interface MtnState {
  pool: Rect | null;
  /** Stream cells [i, j, surface height], pool → rim. */
  stream: [number, number, number][];
}
const st = (c: Ctx) => c.state as unknown as MtnState;
const N4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Outward (empty) neighbour direction of a rim column, or null. */
function outward(c: Ctx, i: number, j: number): [number, number] | null {
  for (const [di, dj] of N4) if (!c.inside(i + di, j + dj)) return [di, dj];
  return null;
}

export const mountain: BiomeSpec = {
  shape: { n: 2.2, amp: 1.2, jag: 0.24, lobes: 3, bites: 4 },
  keepOut: 1,
  clearingH: BASE,
  grassy: false,
  magma: [2, 3],
  path: PATH,
  height: (c, i, j) => Math.max(BASE, BASE + Math.round((c.noise(i, j) - 0.35) * 2.6)),
  plan: (c) => {
    const s = st(c);
    s.pool = null;
    s.stream = [];
    // Lava pool: a raised basin close to the rim, so its short stream spills over the nearest cliff.
    const pool = c.claim(3, 3, { name: 'lava pool', margin: 3, apron: 1, h: POOL_H, prefer: (ci, cj) => -Math.abs(c.rim(Math.round(ci), Math.round(cj)) - 4) * 0.8 });
    s.pool = pool;
    if (pool) {
      const cx = pool.i0 + 1;
      const cz = pool.j0 + 1;
      for (let i = pool.i0 - 1; i <= pool.i0 + 3; i++) {
        for (let j = pool.j0 - 1; j <= pool.j0 + 3; j++) {
          const inPool = i >= pool.i0 && i < pool.i0 + 3 && j >= pool.j0 && j < pool.j0 + 3;
          if (c.inside(i, j) && !inPool && !c.shape.pinned[i + j * N]) c.H[i][j] = RIM_H;
        }
      }
      // Stream: staircase run from the pool's edge to the nearest free rim column (never through a landing's forecourt).
      const rimTargets: { t: [number, number]; d: number }[] = [];
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          if (!c.inside(i, j) || c.rim(i, j) > 1.2 || c.shape.pinned[i + j * N] || c.reserved.has(cellKey(i, j)) || !outward(c, i, j)) continue;
          rimTargets.push({ t: [i, j], d: Math.hypot(i - cx, j - cz) });
        }
      }
      rimTargets.sort((a, b) => a.d - b.d);
      let unique: [number, number][] = [];
      for (const { t: target } of rimTargets) {
        let wi = cx;
        let wj = cz;
        const walk: [number, number][] = [];
        let bad = false;
        for (let guard = 0; guard < 40 && (wi !== target[0] || wj !== target[1]); guard++) {
          const di = target[0] - wi;
          const dj = target[1] - wj;
          if (Math.abs(di) > Math.abs(dj) || (Math.abs(di) === Math.abs(dj) && guard % 2 === 0)) wi += Math.sign(di);
          else wj += Math.sign(dj);
          const inPool = wi >= pool.i0 && wi < pool.i0 + 3 && wj >= pool.j0 && wj < pool.j0 + 3;
          if (inPool) continue;
          const key = cellKey(wi, wj);
          // pool apron cells are reserved (they are ours); anything else reserved belongs to a landing / the prop clearing
          const ours = wi >= pool.i0 - 1 && wi <= pool.i0 + 3 && wj >= pool.j0 - 1 && wj <= pool.j0 + 3;
          if (!c.inside(wi, wj) || (!ours && c.reserved.has(key)) || c.solid.has(key)) {
            bad = true;
            break;
          }
          walk.push([wi, wj]);
        }
        if (!bad && walk.length) {
          unique = walk;
          break;
        }
      }
      if (unique.length) {
        const total = unique.length;
        unique.forEach(([i, j], n) => {
          const h = Math.max(BASE, POOL_H - Math.floor(((n + 1) * (POOL_H - BASE)) / Math.max(1, total)));
          c.H[i][j] = h;
          s.stream.push([i, j, h]);
          c.solid.add(cellKey(i, j));
          c.reserve(i, j);
        });
        for (const [i, j, h] of s.stream) {
          for (const [di, dj] of N4) {
            const a = i + di;
            const b = j + dj;
            if (!c.inside(a, b) || s.stream.some(([x, y]) => x === a && y === b) || c.shape.pinned[a + b * N]) continue;
            if (a >= pool.i0 && a < pool.i0 + 3 && b >= pool.j0 && b < pool.j0 + 3) continue;
            const ours = a >= pool.i0 - 1 && a <= pool.i0 + 3 && b >= pool.j0 - 1 && b <= pool.j0 + 3;
            if (!ours && c.reserved.has(cellKey(a, b))) continue;
            c.H[a][b] = Math.max(c.H[a][b], h);
            c.reserve(a, b);
          }
        }
      }
    }
    // Trophy clearing.
    const a = c.claim(3, 3, {
      margin: 2,
      apron: 1,
      h: BASE,
      prefer: (ci, cj) => -Math.hypot(ci - c.shape.cx, cj - c.shape.cz) * 0.6 + (pool ? Math.hypot(ci - (pool.i0 + 1), cj - (pool.j0 + 1)) * 0.3 : 0),
    });
    if (a) c.setAnchor(a.i0 + 1, a.j0 + 1);
    else c.setAnchor(Math.round(c.shape.cx), Math.round(c.shape.cz));
  },
  relief: (c) => {
    // 2–3 jagged, asymmetric basalt spires of different heights (off-centre, strata).
    const heights = [8, 6, 5];
    const spots = c.scatter(3, 4, 2, undefined, (i, j) => Math.hypot(i - c.shape.cx, j - c.shape.cz) * -0.25 + c.rim(i, j) * 0.15);
    spots.forEach(([ci, cj], n) => {
      const r = 2.1 + (heights[n] ?? 5) * 0.14 + c.rng() * 0.5;
      const sx = 0.8 + c.rng() * 0.5; // asymmetric: squashed along one axis
      const sz = 0.8 + c.rng() * 0.5;
      const rot = c.rng() * 3;
      for (let j = Math.floor(cj - r - 1); j <= Math.ceil(cj + r + 1); j++) {
        for (let i = Math.floor(ci - r - 1); i <= Math.ceil(ci + r + 1); i++) {
          if (!c.inside(i, j) || c.rim(i, j) < 1 || c.reserved.has(cellKey(i, j)) || c.solid.has(cellKey(i, j))) continue;
          const dx = i - ci;
          const dz = j - cj;
          const ux = (dx * Math.cos(rot) + dz * Math.sin(rot)) / sx;
          const uz = (-dx * Math.sin(rot) + dz * Math.cos(rot)) / sz;
          const f = 1 - Math.hypot(ux, uz) / r;
          if (f <= 0) continue;
          const add = Math.round((heights[n] ?? 5) * Math.pow(f, 0.95) + (c.noise(i * 1.7, j * 1.7) - 0.5) * 2.2 * f);
          c.H[i][j] = Math.min(12, Math.max(c.H[i][j], BASE + add));
        }
      }
    });
  },
  // Spire tops are paler (ash-dusted basalt), so the peaks read against the darker walls.
  top: (_c, _i, _j, h) => (h >= 10 ? 0xa59d92 : h >= 8 ? 0x8d8276 : strata(h - 1)),
  body: (_c, _i, _j, k) => strata(k),
  decorate: (c) => {
    const s = st(c);
    // Crater pool.
    if (s.pool) {
      const [px, pz] = columnToLocal(s.pool.i0 + 1, s.pool.j0 + 1);
      const py = c.H[s.pool.i0 + 1][s.pool.j0 + 1] * VOXEL;
      c.sprites.push({ p: [px, py + 0.08, pz], color: 0xff922e, size: 2.3, mode: 2, day: 0.18, phase: 0 });
      for (let i = s.pool.i0; i < s.pool.i0 + 3; i++) {
        for (let j = s.pool.j0; j < s.pool.j0 + 3; j++) {
          if (!c.inside(i, j)) continue;
          const k = c.H[i][j] - 1;
          c.put(i, k, j, c.pick(LAVA), { glow: true, phase: 0 });
          const [x, z] = columnToLocal(i, j);
          c.lavaSurface.push([x, (k + 1) * VOXEL, z]);
        }
      }
    }
    // Fill the risers as well as the treads so every step touches its upstream neighbour.
    let level = POOL_H;
    s.stream.forEach(([i, j, h], n) => {
      const lip = Math.max(h, level - 1);
      for (let k = h - 1; k < lip; k++) {
        c.put(i, k, j, LAVA[n % 2], { glow: true, phase: -(n + 1) * FLOW });
      }
      const [x, z] = columnToLocal(i, j);
      c.lavaSurface.push([x, lip * VOXEL, z]);
      level = lip;
      if (n !== s.stream.length - 1) return;
      const out = outward(c, i, j);
      if (!out) return;
      const [dx, dz] = out;
      // Embed the back of the curtain slightly into the lip to seal the join.
      const pos: [number, number, number] = [x + dx * .36, level * VOXEL, z + dz * .36];
      c.features.push({ kind: 'lavaFall', pos, yaw: Math.atan2(dx, dz) });
    });

    // Glowing magma cracks running down the outer cliff walls (emissive veins that reuse the lava pulse, phase falls downhill).
    const rimCells: [number, number][] = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (c.inside(i, j) && c.rim(i, j) <= 1.2 && outward(c, i, j) && !c.shape.pinned[i + j * N] && !s.stream.some(([a, b]) => a === i && b === j)) rimCells.push([i, j]);
    const picks: [number, number][] = [];
    for (const [i, j] of shuffled(rimCells, c.rng)) {
      if (picks.length >= 4) break;
      if (c.H[i][j] < 4 || picks.some(([a, b]) => Math.hypot(a - i, b - j) < 3.2)) continue;
      picks.push([i, j]);
    }
    for (const [si, sj] of picks) {
      let i = si;
      let j = sj;
      const top = c.H[i][j] - 1;
      const bottom = -Math.min(7, 1 + Math.floor(c.rng() * 6));
      let n = 0;
      let last = top;
      for (let k = top; k >= bottom; k--) {
        if (c.grid.kind(i, k, j) !== 1) break;
        c.put(i, k, j, LAVA[(n + (c.rng() < 0.3 ? 1 : 0)) % 2], { glow: true, phase: -n * FLOW * 0.6 });
        last = k;
        // zig-zag along the face: hop to a neighbouring rim column that is still exposed
        if (c.rng() < 0.3) {
          const opts = N4.map(([di, dj]) => [i + di, j + dj] as [number, number]).filter(([a, b]) => c.inside(a, b) && outward(c, a, b) && c.grid.kind(a, k - 1, b) === 1 && !c.shape.pinned[a + b * N]);
          if (opts.length) {
            const [a, b] = opts[Math.floor(c.rng() * opts.length)];
            if (k > bottom && c.grid.kind(a, k, b) === 1) {
              c.put(a, k, b, LAVA[n % 2], { glow: true, phase: -n * FLOW * 0.6 });
              i = a;
              j = b;
            }
          }
        }
        n++;
      }
      if (n && c.grid.kind(i, last - 1, j) === 0) {
        const [x, z] = columnToLocal(i, j);
        c.lavaTips.push([x, last * VOXEL, z]);
      }
    }

    // Small dark-stone overhangs: ledges that jut past the rim at height, with open air below (they read as rock shelves).
    const high = rimCells.filter(([i, j]) => c.H[i][j] >= 6 && !c.reserved.has(cellKey(i, j))).sort(() => c.rng() - 0.5);
    let ledges = 0;
    const used: [number, number][] = [];
    for (const [i, j] of high) {
      if (ledges >= 3) break;
      const o = outward(c, i, j);
      if (!o || used.some(([a, b]) => Math.hypot(a - i, b - j) < 3.5)) continue;
      const h = c.H[i][j];
      const reach = 1 + (c.rng() < 0.5 ? 1 : 0);
      let placed = false;
      for (let r = 1; r <= reach; r++) {
        const a = i + o[0] * r;
        const b = j + o[1] * r;
        if (a < 0 || b < 0 || a >= N || b >= N || c.inside(a, b)) break;
        const bandHeights = r === 1 ? [h - 3, h - 2] : [h - 2];
        for (const k of bandHeights) c.put(a, k, b, c.j(BASALT[(a + b + k) % 3], 0.06));
        // widen sideways along the face by one column
        const sa = a + o[1];
        const sb = b + o[0];
        if (r === 1 && c.rng() < 0.7 && sa >= 0 && sb >= 0 && sa < N && sb < N && !c.inside(sa, sb) && c.inside(i + o[1], j + o[0])) {
          c.put(sa, h - 2, sb, c.j(BASALT[(sa + sb) % 3], 0.06));
        }
        placed = true;
      }
      if (placed) {
        used.push([i, j]);
        ledges++;
      }
    }

    // Plant the summit pennant on the highest exposed stone.
    let peak = 0;
    let summit: [number, number] | undefined;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const h = c.grid.top(i, j);
      if (h > peak && c.grid.kind(i, h - 1, j) === 1) {
        peak = h;
        summit = [i, j];
      }
    }
    if (summit) {
      const [x, z] = columnToLocal(...summit);
      const y = peak * VOXEL;
      c.box([x, y + .68, z], [.085, 1.36, .085], 0x4a3954);
      c.lit([x, y + 1.4, z], .14, 0xffce54);
      c.features.push({ kind: 'pennant', pos: [x + .05, y + 1.04, z] });
    }
    // The crater is the best bath in the archipelago, if you happen to be a ghost.
    if (s.pool) {
      const [x, z] = columnToLocal(s.pool.i0 + 1.25, s.pool.j0 + 0.55);
      c.features.push({ kind: 'boo', pos: [x, c.H[s.pool.i0 + 1][s.pool.j0 + 1] * VOXEL - 0.2, z], peek: [0, 0.1, 0], yaw: 0.5, bath: true });
    }
    // A goat, somewhere no goat should be able to reach.
    const ledge = c.scatter(1, 1, 1, (i, j) => c.H[i][j] >= 5 && c.H[i][j] <= 9 && c.grid.top(i, j) === c.H[i][j] && !(s.pool && Math.hypot(i - s.pool.i0 - 1, j - s.pool.j0 - 1) < 3), (i, j) => i * 0.5 + j * 0.9 + c.H[i][j] * 0.4)[0];
    if (ledge) {
      c.features.push({ kind: 'keeper', who: 'goat', pos: c.surf(...ledge), yaw: 0.9 });
      c.reserve(...ledge);
    }
    // Loose basalt rubble.
    for (const [i, j] of c.scatter(4, 2, 1)) {
      rock(c, spot(c, i, j, 0.12), 0.9 + c.rng() * 0.7, 0x3d302a);
      c.reserve(i, j);
    }
  },
};
