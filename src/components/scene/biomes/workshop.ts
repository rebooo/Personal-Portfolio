import { VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type Vec3 } from '../voxel';
import type { BiomeSpec, Ctx, Rect } from './ctx';
import { DIRT } from './underside';
import { IRON, WOOD, WOOD_DARK, barrel, crate, hidesView, rock, spot, stack } from './decor';

const SAND_TOP = [0xc49a6c, 0xd8b48a, 0xe0c096];
const SANDSTONE = [0xb98a5c, 0xa8784e, 0xc49a6c];
const FURNACE_STONE = [0x7a7d85, 0x6e717a, 0x868992];
const BRICK = [0xb64730, 0x903b30];
const CACTUS = [0x5d9c4e, 0x4c8a44];
const PATH = [0xb9a37a, 0xa89268, 0x9a8a68, 0xc2ad84];
const PLANK = 0x358e94;

const SHELTER_H = 4;
/** Shelter footprint: 5 columns along i (back wall → open front) × 5 along j. */
const SW = 5;
const SD = 5;
const ROOF_BACK = 2.75; // above the floor
const ROOF_FRONT = 2.2;

interface WorkshopState {
  shelter: Rect | null;
  track: { rect: Rect; alongI: boolean } | null;
}
const st = (c: Ctx) => c.state as unknown as WorkshopState;
const roofAt = (r: Rect, i: number) => ROOF_BACK + ((ROOF_FRONT - ROOF_BACK) * (i - r.i0)) / (r.w - 1);

/** Open-air timber shelter: 4 posts + sloped plank roof over the furnace and the anvil clearing. */
function shelter(c: Ctx, r: Rect) {
  const k0 = SHELTER_H;
  const y0 = k0 * VOXEL;
  const { i0, j0 } = r;
  // Stone furnace against the back wall (2 columns deep, 3 wide, 3 high) with a glowing mouth facing the open front (+i).
  for (let k = k0; k < k0 + 3; k++) {
    for (let i = i0 + 1; i <= i0 + 2; i++) for (let j = j0 + 1; j <= j0 + 3; j++) c.put(i, k, j, c.j(c.pick(FURNACE_STONE), 0.05));
  }
  c.grid.clear(i0 + 2, k0, j0 + 2); // the mouth
  c.put(i0 + 2, k0 - 1, j0 + 2, 0x2a2420); // soot on the floor of the mouth
  const chimneyJ = j0 + 3;
  for (let k = k0 + 3; k < k0 + 7; k++) c.put(i0 + 1, k, chimneyJ, c.j(BRICK[k % 2], 0.04));
  const [mx, mz] = columnToLocal(i0 + 2, j0 + 2);
  c.features.push({ kind: 'furnaceGlow', pos: [mx - 0.1, y0 + 0.25, mz], rotY: Math.PI / 2 });
  const [cx, cz] = columnToLocal(i0 + 1, chimneyJ);
  const topY = (k0 + 7) * VOXEL;
  c.features.push({ kind: 'smoke', pos: [cx, topY + 0.05, cz] });
  c.features.push({ kind: 'embers', sources: [[cx, topY + 0.1, cz]] });
  c.box([cx, topY + 0.03, cz], [0.62, 0.06, 0.62], 0x4a2c24);
  c.sprites.push({ p: [mx + 0.05, y0 + 0.4, mz], color: 0xff8a3a, size: 1.5, mode: 0, day: 0.3, phase: 0.5 });

  // Posts, beams and the sloped roof (one plank per column; the chimney column is left open).
  const [x0, z0] = columnToLocal(i0, j0);
  const [x1, z1] = columnToLocal(i0 + SW - 1, j0 + SD - 1);
  for (const [pi, pz, ii] of [
    [x0, z0, i0],
    [x0, z1, i0],
    [x1, z0, i0 + SW - 1],
    [x1, z1, i0 + SW - 1],
  ] as [number, number, number][]) {
    const h = roofAt(r, ii);
    c.box([pi, y0 + h / 2, pz], [0.16, h, 0.16], c.j(WOOD_DARK, 0.05));
    c.box([pi, y0 + 0.12, pz], [0.26, 0.24, 0.26], 0x7d8087); // stone footing
  }
  const slope = Math.atan((ROOF_FRONT - ROOF_BACK) / ((SW - 1) * VOXEL));
  for (const zz of [z0, z1]) {
    c.box([(x0 + x1) / 2, y0 + (ROOF_BACK + ROOF_FRONT) / 2 - 0.08, zz], [Math.hypot(x1 - x0, ROOF_FRONT - ROOF_BACK) + 0.2, 0.12, 0.14], WOOD_DARK, 0, 0, slope);
  }
  for (let i = i0; i < i0 + SW; i++) {
    for (let j = j0; j < j0 + SD; j++) {
      if (i <= i0 + 1 && j === chimneyJ) continue; // chimney opening
      const [x, z] = columnToLocal(i, j);
      const h = roofAt(r, i);
      c.box([x, y0 + h, z], [VOXEL / Math.cos(slope) + 0.02, 0.07, VOXEL + 0.02], c.j(i % 2 ? PLANK : 0x337487, 0.07), 0, 0, slope);
    }
  }
  // Roof eave facing the open front.
  c.box([x1 + 0.28, y0 + ROOF_FRONT - 0.06, (z0 + z1) / 2], [0.1, 0.12, (z1 - z0) + 0.7], WOOD_DARK);
}

/** Short minecart track (rails + sleepers) ending in a loaded cart and a buffer stop. */
function track(c: Ctx, r: Rect, alongI: boolean) {
  const len = alongI ? r.w : r.d;
  const [ax, az] = columnToLocal(r.i0 + (r.w - 1) / 2, r.j0 + (r.d - 1) / 2);
  const y = c.H[r.i0][r.j0] * VOXEL;
  const L = len * VOXEL;
  const sz = (a: number, b: number): Vec3 => (alongI ? [a, 0.05, b] : [b, 0.05, a]);
  for (const off of [-0.17, 0.17]) c.box([ax + (alongI ? 0 : off), y + 0.065, az + (alongI ? off : 0)], sz(L - 0.1, 0.05), IRON);
  const n = len * 2;
  for (let q = 0; q < n; q++) {
    const t = (q + 0.5 - n / 2) * (L / n);
    c.box([ax + (alongI ? t : 0), y + 0.025, az + (alongI ? 0 : t)], alongI ? [0.09, 0.05, 0.5] : [0.5, 0.05, 0.09], WOOD_DARK);
  }
  // Buffer stop + cart at the far end.
  const end = L / 2 - 0.12;
  const e = (t: number, o = 0): [number, number] => (alongI ? [ax + t, az + o] : [ax + o, az + t]);
  const [bx, bz] = e(end);
  c.box([bx, y + 0.14, bz], alongI ? [0.1, 0.22, 0.5] : [0.5, 0.22, 0.1], WOOD);
  const [kx, kz] = e(end - 0.45);
  const yaw = alongI ? 0 : Math.PI / 2;
  c.features.push({ kind: 'boo', pos: [kx, y - 0.05, kz], peek: [0, 0.46, 0], yaw: 0.4 });
  c.box([kx, y + 0.26, kz], [0.62, 0.3, 0.42], 0x5a5d66, yaw);
  c.box([kx, y + 0.42, kz], [0.66, 0.05, 0.46], 0x3a3d44, yaw);
  c.box([kx, y + 0.17, kz], [0.64, 0.05, 0.44], 0x44474f, yaw);
  for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) {
    const wx = kx + (alongI ? dx : dz);
    const wz = kz + (alongI ? dz : dx);
    c.box([wx, y + 0.1, wz], 0.12, 0x2a2c31, yaw);
  }
  const ore = [0x2b2b2b, 0xc9a98a, 0xe6b422, 0x2b2b2b, 0xb8693f, 0xc9a98a];
  for (let q = 0; q < 9; q++) {
    const dx = (c.rng() - 0.5) * 0.46;
    const dz = (c.rng() - 0.5) * 0.28;
    const s = 0.09 + c.rng() * 0.07;
    const wx = kx + (alongI ? dx : dz);
    const wz = kz + (alongI ? dz : dx);
    c.box([wx, y + 0.45 + s / 2 - 0.02 + (1 - Math.abs(dx) * 2) * 0.03, wz], s, c.pick(ore), c.rng() * 2);
  }
}

function workbench(c: Ctx, near: [number, number]) {
  const spots = c.scatter(1, 1, 2, undefined, (i, j) => -Math.hypot(i - near[0], j - near[1]));
  if (!spots.length) return;
  const [i, j] = spots[0];
  const [x, y0, z] = spot(c, i, j, 0.02);
  c.box([x, y0 + 0.25, z], [1.0, 0.5, 0.5], 0x8a6a42, 0.2);
  c.box([x, y0 + 0.525, z], [1.04, 0.05, 0.54], 0x6b4f30, 0.2);
  c.box([x - 0.22, y0 + 0.58, z + 0.08], [0.22, 0.05, 0.07], 0x4a3322, 0.5); // hammer haft
  c.box([x - 0.32, y0 + 0.6, z + 0.04], [0.1, 0.09, 0.08], 0x4a4e57, 0.5); // hammer head
  c.box([x + 0.28, y0 + 0.58, z - 0.05], [0.16, 0.06, 0.1], 0xc0392b, -0.2); // a red ledger
  c.reserve(i, j);
  // the bench is ~2 columns wide: keep its neighbour free too
  for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) c.reserve(a, b);
}

export const workshop: BiomeSpec = {
  shape: { n: 2.6, amp: 1.0, jag: 0.12, lobes: 2, bites: 3, terrace: true },
  keepOut: 1,
  clearingH: SHELTER_H,
  grassy: false,
  magma: [1, 1],
  path: PATH,
  height: (c, i, j) => {
    const n = c.noise(i * 0.8 + 3, j * 0.8);
    return 3 + (n < 0.38 ? 0 : n < 0.68 ? 1 : 2);
  },
  plan: (c) => {
    const s = st(c);
    s.shelter = null;
    s.track = null;
    const prefer = (ci: number, cj: number) => -(ci + cj) * 0.25 - Math.hypot(ci - c.shape.cx, cj - c.shape.cz) * 0.3;
    const r = c.claim(SW, SD, { name: 'shelter', margin: 2, apron: 1, h: SHELTER_H, solid: false, prefer });
    s.shelter = r;
    if (r) {
      c.setAnchor(r.i0 + 4, r.j0 + 2);
      // The furnace block and the posts are obstacles; the open floor is not.
      for (let i = r.i0 + 1; i <= r.i0 + 2; i++) for (let j = r.j0 + 1; j <= r.j0 + 3; j++) c.solid.add(`${i},${j}`);
      for (const i of [r.i0, r.i0 + SW - 1]) for (const j of [r.j0, r.j0 + SD - 1]) c.solid.add(`${i},${j}`);
    } else {
      const a = c.claim(3, 3, { margin: 2, h: SHELTER_H, solid: false });
      c.setAnchor(a ? a.i0 + 1 : Math.round(c.shape.cx), a ? a.j0 + 1 : Math.round(c.shape.cz));
    }
    // Minecart track on its own flat strip, as far from the shelter as the island allows.
    const [ai, aj] = c.anchor;
    const alongI = c.rng() < 0.5;
    const far = (ci: number, cj: number) => Math.hypot(ci - ai, cj - aj) * 0.5 - Math.abs(Math.hypot(ci - ai, cj - aj) - 6) * 0.4;
    for (const len of [6, 5, 4]) {
      const tr = c.claim(alongI ? len : 2, alongI ? 2 : len, { name: len === 4 ? 'minecart track' : undefined, margin: 2, apron: 1, h: 3, solid: true, prefer: far });
      if (tr) {
        s.track = { rect: tr, alongI };
        break;
      }
    }
  },
  relief: (c) => {
    // Sandstone terraces: a couple of stepped plateaus.
    const spots = c.scatter(3, 4, 3, undefined, (i, j) => Math.hypot(i - c.shape.cx, j - c.shape.cz) * 0.3);
    spots.forEach(([i, j], n) => c.hill(i, j, 1.7 + c.rng() * 0.9, n === 0 ? 2 : 1, SAND_TOP));
  },
  top: (c, _i, _j, h) => c.j(SAND_TOP[Math.min(2, Math.max(0, h - 3))] ?? SAND_TOP[0], 0.03),
  body: (_c, _i, _j, k) => SANDSTONE[k % 3] ?? DIRT[0],
  decorate: (c) => {
    const s = st(c);
    if (s.shelter) shelter(c, s.shelter);
    if (s.track) track(c, s.track.rect, s.track.alongI);
    const [ai, aj] = c.anchor;
    workbench(c, [ai + 3, aj + 2]);
    {
      const [ax, az] = columnToLocal(ai, aj);
      const ay = c.H[ai][aj] * VOXEL;
      c.features.push({ kind: 'keeper', who: 'smith', pos: [ax - 0.56, ay, az + 0.1], yaw: Math.PI / 2 - 0.15 });
    }

    // Barrels (a little pyramid + a vertical stack) and crates of different heights, near the shelter.
    const near = (i: number, j: number) => -Math.hypot(i - ai, j - aj);
    const stacks = c.scatter(5, 2, 1, undefined, near);
    stacks.forEach(([i, j], n) => {
      const p = spot(c, i, j, 0.04);
      if (n === 0) {
        barrel(c, [p[0] - 0.19, p[1], p[2]]);
        barrel(c, [p[0] + 0.19, p[1], p[2]]);
        barrel(c, [p[0], p[1] + 0.4, p[2]]);
      } else if (n === 1) stack(c, p, 2, 'barrel');
      else stack(c, p, n === 2 ? 3 : n === 3 ? 1 : 2, 'crate');
      c.reserve(i, j);
    });
    crate(c, ((): Vec3 => {
      const q = c.scatter(1, 1, 1, undefined, near)[0];
      return q ? spot(c, q[0], q[1], 0.1) : [0, 0, 0];
    })(), 0.3);

    // Cacti and rocks on the outer sand.
    for (const [i, j] of c.scatter(3, 3, 1, (a, b) => !hidesView(a, b, ai, aj, 10, 4.5), (a, b) => -(c.rim(a, b))).slice(0, 3)) {
      const h = c.H[i][j];
      const tall = 2 + (c.rng() < 0.5 ? 1 : 0);
      for (let n = 0; n < tall; n++) c.put(i, h + n, j, c.j(c.pick(CACTUS), 0.05));
      const di = c.rng() < 0.5 ? 1 : -1;
      if (c.inside(i + di, j)) {
        c.grid.setIfEmpty(i + di, h + 1, j, c.j(CACTUS[1], 0.05));
        c.grid.setIfEmpty(i + di, h + 2, j, c.j(CACTUS[0], 0.05));
      }
      c.reserve(i, j);
    }
    for (const [i, j] of c.scatter(3, 2, 1)) {
      rock(c, spot(c, i, j, 0.12), 0.9 + c.rng() * 0.6, 0xa8896a);
      c.reserve(i, j);
    }
  },
};
