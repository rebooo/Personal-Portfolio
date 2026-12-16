import { COLUMNS as N, UNDERSIDE_DEPTH, VOXEL } from '../../../data/loadChunks';
import { CELL_SOLID, columnToLocal, shuffled, type Vec3 } from '../voxel';
import type { BiomeSpec, Ctx, Rect } from './ctx';
import { brazier, crystals, rock, spot } from './decor';

const BASE = 3; // plateau height (voxels)
const IRON = [0xd8d8dc, 0xbfc2c8];
const STONE_TIER = [0x68a1ac, 0x447a90];
const PLAZA = [0x648996, 0x638591];
const WALL = [0x7d7f86, 0x6a6d75, 0x8a8d94];
const CRACKED = [0x55585f, 0x4a4d54];
const MOSS = [0x4a7a35, 0x3f6b2f];
const PATH = [0x6a6d75, 0x5b5e66, 0x7a7d85, 0x8a8d94];
const TIER_H = 2; // voxels per tier

interface BeaconState {
  plaza: Rect | null;
  c: [number, number];
}
const st = (c: Ctx) => c.state as unknown as BeaconState;

/** Crystal clusters jutting from the cliff sides and the underside of the rock. */
function sideCrystals(c: Ctx, count: number) {
  const g = c.grid;
  interface Cand {
    p: Vec3;
    hx: number;
    hz: number;
    lean: number;
  }
  const side: Cand[] = [];
  const under: Cand[] = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (!c.inside(i, j) || c.rim(i, j) > 1.5) continue;
      const [x, z] = columnToLocal(i, j);
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (c.inside(i + di, j + dj)) continue;
        for (let k = -6; k < c.H[i][j] - 1; k++) {
          if (g.kind(i, k, j) === CELL_SOLID && g.kind(i + di, k, j + dj) === 0) {
            side.push({ p: [x + di * 0.25, (k + 0.5) * VOXEL, z + dj * 0.25], hx: di, hz: dj, lean: 1.15 });
          }
        }
      }
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (!c.inside(i, j)) continue;
      for (let k = -3; k >= -UNDERSIDE_DEPTH; k--) {
        if (g.kind(i, k, j) === CELL_SOLID && g.kind(i, k - 1, j) === 0) {
          const [x, z] = columnToLocal(i, j);
          under.push({ p: [x, k * VOXEL, z], hx: c.rng() - 0.5, hz: c.rng() - 0.5, lean: Math.PI - 0.3 });
          break;
        }
      }
    }
  }
  const take = (cands: Cand[], n: number, sep: number) => {
    const used: Vec3[] = [];
    for (const cd of shuffled(cands, c.rng)) {
      if (used.length >= n) break;
      if (used.some((u) => Math.hypot(u[0] - cd.p[0], u[1] - cd.p[1], u[2] - cd.p[2]) < sep)) continue;
      used.push(cd.p);
      crystals(c, cd.p, cd.hx, cd.hz, cd.lean, 3 + Math.floor(c.rng() * 2));
    }
  };
  take(side, Math.ceil(count / 2), 2.2);
  take(under, Math.floor(count / 2), 1.8);
}

/** An intentional monument: 5×5 iron tier → 3×3 stone tier → glass-bright beacon block, a pillar + lamp on each corner, a weathered ring wall, braziers and crystals. */
export const beacon: BiomeSpec = {
  shape: { n: 2.9, amp: 1.0, jag: 0.1, lobes: 2, bites: 3 },
  keepOut: 1,
  clearingH: BASE,
  grassy: false,
  magma: [2, 3],
  path: PATH,
  height: (c, i, j) => BASE + (c.noise(i, j) > 0.78 ? 1 : 0),
  plan: (c) => {
    const s = st(c);
    // 7×7 = pyramid + ring wall; a crowded island falls back to the bare 5×5 pyramid.
    s.plaza = null;
    for (const size of [7, 5]) {
      s.plaza = c.claim(size, size, { name: size === 5 ? 'monument plaza' : undefined, margin: 2, apron: 1, h: BASE, prefer: (ci, cj) => -Math.hypot(ci - c.shape.cx, cj - c.shape.cz) });
      if (s.plaza) break;
    }
    const half = s.plaza ? (s.plaza.w - 1) / 2 : 3;
    s.c = s.plaza ? [s.plaza.i0 + half, s.plaza.j0 + half] : [Math.round(c.shape.cx), Math.round(c.shape.cz)];
    if (s.plaza) {
      for (let i = s.plaza.i0; i < s.plaza.i0 + s.plaza.w; i++) for (let j = s.plaza.j0; j < s.plaza.j0 + s.plaza.d; j++) c.topOverride.set(`${i},${j}`, PLAZA[(i + j) % 2]);
    }
    const [pi, pj] = s.c;
    const a = c.claim(3, 3, { name: 'lantern clearing', margin: 2, apron: 1, h: BASE, prefer: (ci, cj) => -Math.abs(Math.hypot(ci - pi, cj - pj) - 5.8) - ci * 0.05 });
    if (a) c.setAnchor(a.i0 + 1, a.j0 + 1);
    else c.setAnchor(Math.min(N - 2, pi + 5), pj);
  },
  relief: (c) => {
    const spots = c.scatter(2, 5, 3, undefined, (i, j) => Math.hypot(i - c.shape.cx, j - c.shape.cz) * 0.3);
    spots.forEach(([i, j]) => c.hill(i, j, 1.6 + c.rng() * 0.6, 1, [0x58798c, 0x547384]));
  },
  top: (c, _i, _j) => (c.rng() < 0.5 ? 0x58798c : 0x547384),
  body: (c) => (c.rng() < 0.5 ? 0x49647c : 0x577189),
  decorate: (c) => {
    const s = st(c);
    const [pi, pj] = s.c;
    const C = [pi, pj] as const;
    for (let k = BASE; k < BASE + TIER_H; k++) {
      for (let i = C[0] - 2; i <= C[0] + 2; i++) for (let j = C[1] - 2; j <= C[1] + 2; j++) c.put(i, k, j, c.j(IRON[(i + j + k) % 2], 0.02));
    }
    for (let k = BASE + TIER_H; k < BASE + 2 * TIER_H; k++) {
      for (let i = C[0] - 1; i <= C[0] + 1; i++) for (let j = C[1] - 1; j <= C[1] + 1; j++) c.put(i, k, j, c.j(STONE_TIER[(i + j + k) % 2], 0.03));
    }
    const BLOCK = BASE + 2 * TIER_H;
    c.put(C[0], BLOCK, C[1], 0xa6f0ff, { glow: true });
    // Corner pillars of the bottom tier, topped with warm glowing caps.
    for (const [i, j] of [
      [C[0] - 2, C[1] - 2],
      [C[0] - 2, C[1] + 2],
      [C[0] + 2, C[1] - 2],
      [C[0] + 2, C[1] + 2],
    ]) {
      c.put(i, BASE + TIER_H, j, c.j(0x7d7f86, 0.03));
      c.put(i, BASE + TIER_H + 1, j, 0xffd27a, { glow: true });
    }
    const [x, z] = columnToLocal(C[0], C[1]);
    c.features.push({ kind: 'beam', pos: [x, (BLOCK + 1) * VOXEL, z] });

    // Weathered ring wall around the monument: partial, uneven, with missing blocks, moss and cracked stone.
    if (s.plaza && s.plaza.w >= 7) {
      const [ai, aj] = c.anchor;
      const toA = Math.atan2(aj - C[1], ai - C[0]);
      const sites: Vec3[] = [];
      for (let di = -3; di <= 3; di++) {
        for (let dj = -3; dj <= 3; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== 3) continue;
          const i = C[0] + di;
          const j = C[1] + dj;
          if (!c.inside(i, j) || c.pathSet.has(`${i},${j}`)) continue;
          const ang = Math.atan2(dj, di);
          const gap = Math.abs(Math.atan2(Math.sin(ang - toA), Math.cos(ang - toA))) < 0.5; // keep the way in open
          const isCorner = Math.abs(di) === 3 && Math.abs(dj) === 3;
          if (gap || (!isCorner && c.rng() < 0.28)) continue;
          const hgt = isCorner ? 3 : 1 + Math.floor(c.rng() * 3);
          for (let n = 0; n < hgt; n++) {
            if (n === hgt - 1 && n > 0 && c.rng() < 0.3) continue; // missing top block
            const r = c.rng();
            const col = r < 0.2 ? c.pick(MOSS) : r < 0.4 ? c.pick(CRACKED) : c.pick(WALL);
            c.put(i, BASE + n, j, c.j(col, 0.05));
          }
          if (isCorner && sites.length < 3 && c.rng() < 0.8) {
            // braziers stand on the corner plinths
            const [bx, bz] = columnToLocal(i, j);
            sites.push([bx, (BASE + hgt) * VOXEL, bz]);
          }
        }
      }
      // fallen blocks
      for (let n = 0; n < 4; n++) {
        const [i, j] = [C[0] + Math.round((c.rng() - 0.5) * 8), C[1] + Math.round((c.rng() - 0.5) * 8)];
        if (c.inside(i, j) && !c.pathSet.has(`${i},${j}`) && c.H[i][j] === BASE && c.grid.kind(i, BASE, j) === 0) rock(c, spot(c, i, j, 0.1), 0.8, 0x6a6d75);
      }
      const flames: Vec3[] = [];
      for (const p of sites) flames.push(brazier(c, p));
      if (flames.length) c.features.push({ kind: 'flames', sites: flames });
    }

    // Cyan crystal clusters: on the surface rock, on the cliff sides and under the island.
    for (const [i, j] of c.scatter(3, 3, 2, (a, b) => Math.hypot(a - C[0], b - C[1]) > 4.4, (a, b) => -c.rim(a, b) * 0.4)) {
      const [cx, cy, cz] = spot(c, i, j, 0.12);
      crystals(c, [cx, cy, cz], c.rng() - 0.5, c.rng() - 0.5, 0.3, 4);
      rock(c, [cx + 0.2, cy, cz + 0.1], 0.9, 0x547384);
      c.reserve(i, j);
    }
    sideCrystals(c, 6);
    // Outgoing parcels and a red pillar box by the foot of the signal tower.
    const [mx, my, mz] = c.surf(...c.anchor);
    const bx = mx - 0.54;
    c.box([bx, my + .44, mz], [.56, .88, .52], 0xc33836);
    c.box([bx, my + .95, mz], [.66, .16, .62], 0xf45140);
    c.box([bx, my + .66, mz + .27], [.38, .09, .03], 0x291e38);
    c.box([bx, my + .4, mz + .27], [.27, .19, .035], 0xffe79b);
    c.box([bx, my + .06, mz], [.62, .12, .6], 0x253348);
    for (const dx of [.46, .92]) {
      const h = dx < .5 ? .34 : .47;
      c.box([mx + dx, my + h / 2, mz], [.4, h, .45], 0xca8444);
      c.box([mx + dx, my + h / 2, mz], [.075, h + .02, .47], 0xffedbd);
      c.box([mx + dx, my + h / 2, mz], [.42, h + .03, .08], 0xfad99a);
    }
  },
};
