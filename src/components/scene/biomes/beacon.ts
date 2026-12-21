import { COLUMNS as N, UNDERSIDE_DEPTH, VOXEL } from '../../../data/loadChunks';
import { CELL_SOLID, columnToLocal, shade, shuffled, type Vec3 } from '../voxel';
import type { BiomeSpec, Ctx, Rect } from './ctx';
import { brazier, crystals, rock, spot } from './decor';

const BASE = 3; // plateau height (voxels)
const STONE_TIER = [0x8f9bab, 0x9da8b6];
const PLAZA = [0x648996, 0x638591];
const WALL = [0x7d7f86, 0x6a6d75, 0x8a8d94];
const CRACKED = [0x55585f, 0x4a4d54];
const MOSS = [0x4a7a35, 0x3f6b2f];
const PATH = [0x8b93a0, 0x7f8795, 0x969eaa, 0x858d9b];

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

const CREAM = 0xf6ead2;
const RED = 0xd8473f;
const TRIM = 0x33455f;

/** The lighthouse: a stepped stone plinth, a tapering eight-sided tower in broad bands, a railed gallery and the lamp. */
function lighthouse(c: Ctx, ci: number, cj: number) {
  for (let i = ci - 2; i <= ci + 2; i++) {
    for (let j = cj - 2; j <= cj + 2; j++) {
      if (Math.abs(i - ci) === 2 && Math.abs(j - cj) === 2) continue;
      c.put(i, BASE, j, c.j(STONE_TIER[(i + j) & 1], 0.03));
    }
  }
  const [x, z] = columnToLocal(ci, cj);
  let y = (BASE + 1) * VOXEL;
  // Four slabs, each an eighth-turn on, make a true octagon.
  const drum = (w: number, h: number, col: number) => {
    for (let q = 0; q < 4; q++) c.box([x, y + h / 2, z], [w, h - q * 0.002, w * Math.tan(Math.PI / 8)], q % 2 ? shade(col, 0.985) : col, (q * Math.PI) / 4);
    y += h;
  };
  drum(1.72, 0.22, TRIM);
  const door = y;
  const TIERS = 6;
  for (let n = 0; n < TIERS; n++) drum(1.42 - n * 0.092, 0.5, n % 4 < 2 ? CREAM : RED);
  // A blue door towards the path, and little windows climbing the stair.
  c.box([x, door + 0.36, z + 0.72], [0.4, 0.72, 0.08], TRIM);
  c.box([x, door + 0.34, z + 0.75], [0.3, 0.62, 0.07], 0x3f87a6);
  c.box([x + 0.09, door + 0.33, z + 0.795], 0.045, 0xffd27a);
  c.box([x, door - 0.12, z + 0.96], [0.62, 0.2, 0.34], 0x8b93a0);
  for (const [n, side] of [[2, 0], [3, 1], [4, 0]] as const) {
    const off = (1.42 - n * 0.092) / 2 + 0.012;
    const wy = door + n * 0.5 + 0.24;
    const at: Vec3 = side ? [x + off, wy, z] : [x, wy, z + off];
    c.box(at, side ? [0.03, 0.34, 0.27] : [0.27, 0.34, 0.03], TRIM);
    c.lit([at[0] + (side ? 0.016 : 0), wy, at[2] + (side ? 0 : 0.016)], side ? [0.02, 0.24, 0.17] : [0.17, 0.24, 0.02], 0xffd27a);
    c.glow([at[0] + (side ? 0.1 : 0), wy, at[2] + (side ? 0 : 0.1)], 0xffc46b, 0.7, 2, 0.1);
  }
  // Gallery and rail.
  drum(1.36, 0.1, TRIM);
  const deck = y;
  for (let n = 0; n < 8; n++) {
    const a = (n * Math.PI) / 4 + Math.PI / 8;
    c.box([x + Math.sin(a) * 0.68, deck + 0.15, z + Math.cos(a) * 0.68], [0.045, 0.3, 0.045], CREAM);
    c.box([x + Math.cos((n * Math.PI) / 4) * 0.63, deck + 0.29, z + Math.sin((n * Math.PI) / 4) * 0.63], [0.04, 0.04, 0.54], CREAM, (-n * Math.PI) / 4);
  }
  // Lantern room: glass, glazing bars, and a red cap with a brass ball.
  for (let q = 0; q < 4; q++) c.lit([x, deck + 0.34, z], [0.6, 0.56 - q * 0.002, 0.25], 0xffe6a2, (q * Math.PI) / 4);
  for (let n = 0; n < 8; n++) {
    const a = (n * Math.PI) / 4 + Math.PI / 8;
    c.box([x + Math.sin(a) * 0.335, deck + 0.34, z + Math.cos(a) * 0.335], [0.04, 0.6, 0.04], TRIM);
  }
  c.features.push({ kind: 'lamp', pos: [x, deck + 0.34, z] });
  y = deck + 0.64;
  drum(0.98, 0.1, TRIM);
  drum(0.82, 0.14, RED);
  drum(0.56, 0.14, RED);
  drum(0.28, 0.12, RED);
  c.box([x, y + 0.08, z], 0.13, 0xffc64d, Math.PI / 4);
  c.box([x, y + 0.28, z], [0.03, 0.34, 0.03], TRIM);
}

/** The lighthouse on its plinth, inside a weathered ring wall with braziers, crystals and the outgoing post. */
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
  top: (c, i, j) => c.drift([0x587c93, 0x64899c, 0x7097a5], i, j),
  body: (_c, _i, _j, k) => (k % 3 === 1 ? 0x5d7a94 : 0x4d6985),
  decorate: (c) => {
    const s = st(c);
    const [pi, pj] = s.c;
    const C = [pi, pj] as const;
    lighthouse(c, C[0], C[1]);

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
          if (gap || (!isCorner && c.rng() < 0.46)) continue;
          const hgt = isCorner ? 2 : 1 + (c.rng() < 0.3 ? 1 : 0);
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
    // The postmaster, and someone keeping very still behind the pillar box.
    {
      const [px, py, pz] = c.surf(...c.anchor);
      c.features.push({ kind: 'keeper', who: 'pelican', pos: [px + 0.62, py, pz + 0.62], yaw: 0.35 });
      c.features.push({ kind: 'boo', pos: [px - 0.62, py + 0.28, pz - 0.42], peek: [-0.42, 0.34, 0], yaw: 0.3 });
    }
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
