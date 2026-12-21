import { COLUMNS, VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type Vec3 } from '../voxel';
import { bookshelfLocal, lanternLocal, placeBoxes } from '../props';
import type { BiomeSpec, Ctx, Rect } from './ctx';
import { cellKey } from './ctx';
import { DIRT } from './underside';
import { cherry, pine } from './trees';
import { bookPile, hidesView, lanternPost, planter, runePlate, runeStone, spot } from './decor';

const COBBLE = [0x8f8a98, 0x9a95a2, 0x848090];
const MOSS_PATCH = 0x5d7a3a;
const MOSS = [0x3f7a4c, 0x4f8d50, 0x64a054];
const WALL = [0x8a8a8a, 0x7b7e84, 0x6f7272];
const PATH = [0x9c96a4, 0x918b9a, 0xa59fac, 0x968fa0];
const MOSS_VOX = [0x4a7a35, 0x3f6b2f, 0x5d7a3a];
const BASE = 3;

interface LibState {
  shelves: Rect | null;
  lectern: Rect | null;
  garden: Rect | null;
  arch: Rect | null;
  court: [number, number];
}
const st = (c: Ctx) => c.state as unknown as LibState;
/** Shelf positions (column offsets along the shelf run): every second column, keeping one column free at each end. */
const shelfOffsets = (r: Rect) => [1, 3, 5].filter((o) => o <= r.d - 2);
const inRect = (r: Rect | null, i: number, j: number) => !!r && i >= r.i0 && i < r.i0 + r.w && j >= r.j0 && j < r.j0 + r.d;

/** A mossy stone pillar of `h` voxels whose top is broken (missing blocks) + a fallen block beside it. */
function ruinPillar(c: Ctx, i: number, j: number, h: number) {
  const k0 = c.H[i][j];
  for (let n = 0; n < h; n++) {
    if (n === h - 1 && c.rng() < 0.4) continue;
    const moss = c.rng() < 0.22;
    c.put(i, k0 + n, j, moss ? c.j(c.pick(MOSS_VOX), 0.06) : c.j(c.pick(WALL), 0.06));
  }
  const [x, z] = columnToLocal(i, j);
  const y = c.H[i][j] * VOXEL;
  c.box([x + 0.32, y + 0.09, z + (c.rng() - 0.5) * 0.3], [0.26, 0.18, 0.24], c.j(0x7b7e84, 0.07), c.rng() * 2);
  if (c.rng() < 0.6) c.box([x - 0.2, y + 0.06, z + 0.3], [0.16, 0.12, 0.14], c.j(MOSS_VOX[0], 0.07), c.rng());
  c.reserve(i, j);
}

/** Arched doorway: two 5-high pillars joined by a lintel over a 2-wide, 3-high opening (a block or two missing, mossy). */
function arch(c: Ctx, r: Rect) {
  const i = r.i0;
  const k0 = c.H[i][r.j0];
  for (const j of [r.j0, r.j0 + 3]) {
    for (let n = 0; n < 5; n++) c.put(i, k0 + n, j, c.rng() < 0.18 ? c.j(c.pick(MOSS_VOX), 0.06) : c.j(c.pick(WALL), 0.05));
  }
  for (const j of [r.j0 + 1, r.j0 + 2]) {
    c.put(i, k0 + 3, j, c.j(WALL[1], 0.05));
    if (c.rng() < 0.8) c.put(i, k0 + 4, j, c.j(0xa7aab1, 0.04)); // keystone row
  }
  // Corbels: soften the opening's corners so it reads as an arch.
  c.grid.setIfEmpty(i, k0 + 2, r.j0 + 1, c.j(WALL[2], 0.05));
  if (c.rng() < 0.5) c.grid.clear(i, k0 + 4, r.j0 + 3);
  const [x, z] = columnToLocal(i, r.j0 + 1.5);
  c.box([x + 0.05, c.H[i][r.j0] * VOXEL + 0.07, z + 0.45], [0.22, 0.14, 0.2], c.j(0x7b7e84, 0.07), 0.4);
  c.box([x + 0.28, k0 * VOXEL + 2.55, z + 0.5], [0.3, 0.08, 0.16], MOSS_VOX[0], 0.2);
}

export const library: BiomeSpec = {
  shape: { n: 2.5, amp: 1.0, jag: 0.06, lobes: 2, bites: 3 },
  keepOut: 1,
  clearingH: BASE,
  grassy: true,
  magma: [1, 1],
  path: PATH,
  height: (c, i, j) => BASE + (c.noise(i, j) > 0.64 ? 1 : 0),
  plan: (c) => {
    const s = st(c);
    s.shelves = null;
    s.lectern = null;
    s.garden = null;
    s.arch = null;
    // Bookshelves side by side against the back (low-i) side, open face towards +i.
    let shelves: Rect | null = null;
    for (const len of [7, 5, 3]) {
      shelves = c.claim(3, len, { name: len === 3 ? 'bookshelves' : undefined, margin: 2, apron: 1, h: BASE, solid: false, prefer: (ci, cj) => -ci * 0.4 - Math.hypot(cj - c.shape.cz, ci - c.shape.cx) * 0.1 });
      if (shelves) break;
    }
    s.shelves = shelves;
    if (shelves) {
      // One shelf per odd offset along the run; the middle one is the chunk's `bookshelf` prop.
      const offs = shelfOffsets(shelves);
      c.setAnchor(shelves.i0 + 1, shelves.j0 + offs[Math.floor(offs.length / 2)]);
      for (const jj of offs) c.solid.add(cellKey(shelves.i0 + 1, shelves.j0 + jj));
    } else {
      const a = c.claim(3, 3, { margin: 2, h: BASE, solid: false });
      c.setAnchor(a ? a.i0 + 1 : Math.round(c.shape.cx), a ? a.j0 + 1 : Math.round(c.shape.cz));
    }
    const [ai, aj] = c.anchor;
    s.court = [ai + 3, aj];
    // Terraced stone garden: 3 retaining-wall steps climbing towards the back.
    let garden: Rect | null = null;
    for (const [w, d] of [[6, 3], [6, 2], [4, 3], [4, 2]] as const) {
      garden = c.claim(w, d, { margin: 2, apron: 1, h: BASE, prefer: (ci, cj) => Math.hypot(ci - ai, cj - aj) * 0.45 - ci * 0.2 });
      if (garden) break;
    }
    s.garden = garden;
    if (garden) {
      for (let i = garden.i0; i < garden.i0 + garden.w; i++) {
        const step = Math.floor((i - garden.i0) / 2) + (garden.w < 6 ? 1 : 0);
        for (let j = garden.j0; j < garden.j0 + garden.d; j++) c.H[i][j] = BASE + 2 - step;
      }
    }
    // Lectern with the floating book, a few steps in front of the shelves.
    s.lectern = c.claim(2, 2, { name: 'lectern', margin: 2, apron: 1, h: BASE, prefer: (ci, cj) => -Math.abs(Math.hypot(ci - ai, cj - aj) - 3.6) * 0.8 });
    // Ruined archway, anywhere that does not wall off the view into the court.
    s.arch = c.claim(1, 4, { name: 'archway', margin: 2, apron: 1, h: BASE, prefer: (ci, cj) => Math.hypot(ci - ai, cj - aj) * 0.3 - (hidesView(ci, cj, s.court[0], s.court[1], 9, 8) ? 5 : 0) });
  },
  relief: (c) => {
    const spots = c.scatter(2, 5, 3, undefined, (i, j) => Math.hypot(i - c.shape.cx, j - c.shape.cz) * 0.3);
    spots.forEach(([i, j]) => c.hill(i, j, 1.8 + c.rng() * 0.6, 1, MOSS));
  },
  top: (c, i, j, h) => {
    const s = st(c);
    const inGarden = inRect(s.garden, i, j);
    if (inGarden) return h >= BASE + 2 ? MOSS[1] : c.drift(MOSS, i, j);
    const near = Math.hypot(i - s.court[0], j - s.court[1]);
    if (near <= 3.4 && c.rim(i, j) >= 2) return c.rng() < 0.12 ? MOSS_PATCH : c.pick(COBBLE);
    return c.drift(MOSS, i, j);
  },
  body: (c, i, j, k) => {
    const s = st(c);
    if (inRect(s.garden, i, j) && k >= BASE - 1) return c.pick(WALL);
    return Math.hypot(i - s.court[0], j - s.court[1]) <= 3.4 ? 0x7a7583 : DIRT[k % 2];
  },
  decorate: (c) => {
    const s = st(c);
    const [ai, aj] = c.anchor;
    if (s.shelves) {
      const [bx, bz] = columnToLocal(s.shelves.i0 + 1, s.shelves.j0 + s.shelves.d - 2);
      c.features.push({ kind: 'boo', pos: [bx - 0.42, BASE * VOXEL + 0.42, bz + 0.1], peek: [0, 0.74, 0], yaw: 0.9 });
    }
    // Extra bookshelves beside the prop one (the chunk's own `bookshelf` prop is the middle one).
    if (s.shelves) {
      const offs = shelfOffsets(s.shelves);
      const mid = offs[Math.floor(offs.length / 2)];
      offs.forEach((jj, n) => {
        if (jj === mid && c.prop === 'bookshelf') return;
        const [x, z] = columnToLocal(s.shelves!.i0 + 1, s.shelves!.j0 + jj);
        c.decor.push(...placeBoxes(bookshelfLocal(n * 2 + 1), Math.PI / 2, [x, c.H[s.shelves!.i0 + 1][s.shelves!.j0 + jj] * VOXEL, z]));
      });
      // Book piles in front of the shelves.
      for (let jj = 0; jj < s.shelves.d; jj += 2) {
        const i = s.shelves.i0 + 2;
        if (c.H[i][s.shelves.j0 + jj] === BASE && c.rng() < 0.75) {
          const p = spot(c, i, s.shelves.j0 + jj, 0.1);
          bookPile(c, [p[0] + 0.1, p[1], p[2]]);
        }
      }
    }

    // Lectern with a floating, slowly turning open book.
    if (s.lectern) {
      const r = s.lectern;
      const [lx, lz] = columnToLocal(r.i0 + 0.5, r.j0 + 0.5);
      const ly = c.H[r.i0][r.j0] * VOXEL;
      c.box([lx, ly + 0.28, lz], [0.2, 0.56, 0.2], 0x6b4a2f);
      c.box([lx, ly + 0.6, lz], [0.46, 0.07, 0.4], 0x7a5535);
      c.box([lx - 0.17, ly + 0.66, lz], [0.06, 0.07, 0.4], 0x5a3d27);
      c.features.push({ kind: 'floatingBook', pos: [lx, ly + 1.02, lz] });
      // Rune plate right in front of the lectern.
      const p: Vec3 = [lx + 0.85, ly, lz];
      runePlate(c, p, 0x7fe8ff, 0.62);
    }

    // Terraced garden: planters + small plants, rune stones on the top terrace.
    if (s.garden) {
      const g = s.garden;
      for (let step = 0; step < g.w / 2; step++) {
        const i = g.i0 + step * 2;
        for (const j of [g.j0 + 1, g.j0 + 2].filter((q) => q < g.j0 + g.d)) {
          if (step === 0 && j === g.j0 + 2) {
            const [x, , z] = spot(c, i, j, 0.02);
            runeStone(c, [x + 0.25, c.H[i][j] * VOXEL, z + 0.3], 0.2, step === 0 ? 0xb48cff : 0x7fe8ff);
            continue;
          }
          const [x, y, z] = spot(c, i, j, 0.04);
          if (step < 2) planter(c, [x + 0.25, y, z], 0.85, 0.34);
        }
        for (let q = 0; q < 3; q++) {
          const jj = g.j0 + Math.floor(c.rng() * g.d);
          const ii = i + Math.floor(c.rng() * 2);
          const [x, y, z] = spot(c, ii, jj, 0.15);
          c.box([x, y + 0.09, z], [0.1, 0.18, 0.1], c.j(0x4f8f34, 0.12), c.rng());
          if (c.rng() < 0.6) c.box([x, y + 0.2, z], 0.07, c.pick([0xe04a4a, 0xffd23f, 0xf4f4f4, 0x9a6bd1]));
        }
      }
    }

    if (s.arch) {
      arch(c, s.arch);
      // The night librarian keeps watch from the lintel.
      const [ox, oz] = columnToLocal(s.arch.i0, s.arch.j0 + 1);
      c.features.push({ kind: 'keeper', who: 'owl', pos: [ox, c.grid.top(s.arch.i0, s.arch.j0 + 1) * VOXEL, oz], yaw: 0.6 });
    }
    // A few ruin pillars of broken heights – never between the visitor and the reading court.
    const near = (i: number, j: number) => -Math.hypot(i - ai, j - aj) * 0.3 + c.rim(i, j) * 0.1;
    c.scatter(3, 3, 2, (i, j) => !hidesView(i, j, s.court[0], s.court[1], 9, 4.4), near).forEach(([i, j], n) => ruinPillar(c, i, j, 2 + n));

    // Warm hanging lanterns (emissive + glow sprite, no light) along the paths; one real standing lantern in the courtyard.
    const lanes = c.paths.filter((p) => p.length > 5).sort((a, b) => b.length - a.length);
    let hung = 0;
    const lamps = new Set<string>();
    for (let n = 0; n < lanes.length * 2 && hung < 2; n++) {
      const p = lanes[n % lanes.length];
      const [pi, pj] = p[Math.floor(p.length * (n < lanes.length ? 0.4 : 0.75))];
      const nb = (
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as [number, number][]
      )
        .map(([di, dj]) => [pi + di, pj + dj] as [number, number])
        .find(([a, b]) => c.inside(a, b) && !c.pathSet.has(cellKey(a, b)) && !c.solid.has(cellKey(a, b)) && c.rim(a, b) >= 2 && !lamps.has(cellKey(a, b)));
      if (!nb) continue;
      lanternPost(c, spot(c, nb[0], nb[1], 0.04), Math.atan2(pi - nb[0], pj - nb[1]));
      lamps.add(cellKey(nb[0], nb[1]));
      c.reserve(nb[0], nb[1]);
      hung++;
    }
    if (c.prop !== 'lantern') {
      const cell = c.scatter(1, 1, 2, undefined, (i, j) => -Math.abs(Math.hypot(i - s.court[0], j - s.court[1]) - 2.5))[0];
      if (cell) {
        const [x, y, z] = spot(c, cell[0], cell[1], 0);
        c.decor.push(...placeBoxes(lanternLocal(), 0, [x, y, z]));
        c.features.push({ kind: 'lantern', pos: [x, y, z] });
        c.reserve(cell[0], cell[1]);
      }
    }
    // Second rune plate in the courtyard.
    const rp = c.scatter(1, 1, 2, undefined, (i, j) => -Math.abs(Math.hypot(i - s.court[0], j - s.court[1]) - 2))[0];
    if (rp) {
      runePlate(c, spot(c, rp[0], rp[1], 0), 0xb48cff, 0.56);
      c.reserve(rp[0], rp[1]);
    }

    // Pines ring the rim; the courtyard stays open.
    const crowns: Vec3[] = [];
    for (const [i, j] of c.scatter(6, 2, 1, (a, b) => c.rim(a, b) <= 3.2 && Math.hypot(a - s.court[0], b - s.court[1]) > 4 && !hidesView(a, b, s.court[0], s.court[1], 9, 7) && !hidesView(a, b, ai, aj, 6, 5), (a, b) => -c.rim(a, b))) {
      crowns.push(crowns.length === 0 || crowns.length === 2 ? cherry(c, i, j) : pine(c, i, j, c.rng() < 0.55));
    }
    for (const [i, j] of c.freeCells(0, (a, b) => Math.hypot(a - s.court[0], b - s.court[1]) > 3.2)) {
      const [x, y, z] = c.surf(i, j);
      const n = Math.floor(c.rng() * 3);
      for (let q = 0; q < n; q++) c.sprig([x + (c.rng() - 0.5) * 0.44, y, z + (c.rng() - 0.5) * 0.44], 0.1 + c.rng() * 0.16, c.pick([0x3b7a4a, 0x4f9152, 0x6aa65a]), c.rng() < 0.16 ? c.pick([0xd9c2ff, 0xfff1f4, 0xff9fb4]) : undefined);
    }
    const patches: Vec3[] = [];
    for (const [i, j] of c.scatter(3, 3, 1)) patches.push(c.surf(i, j));
    c.features.push({ kind: 'critters', butterflies: patches, fireflies: crowns });

    // A spring issues from the garden wall, clear of any path to a southern bridge.
    const bank = Array.from({ length: COLUMNS }, (_, i) => i)
      .filter(i => i > 0 && i < COLUMNS - 1)
      .map(i => {
        let j = COLUMNS - 1;
        while (j >= 0 && !c.inside(i, j)) j--;
        return { i, j, score: j - Math.abs(i - COLUMNS * 0.52) * 0.7 };
      })
      .filter(({ i, j }) => j >= 0 && !c.landings.some(l => l.side === 'S' && Math.abs(l.a + 0.5 - i) < 2))
      .sort((a, b) => b.score - a.score)[0];
    if (bank) {
      const [x, y, z] = c.surf(bank.i, bank.j);
      const lip = y - 0.42;
      c.box([x, lip - 0.15, z + 0.31], [1.32, 0.5, 0.46], 0x506b70);
      c.box([x, lip + 0.14, z + 0.32], [1.46, 0.18, 0.55], 0x87ad62);
      for (const dx of [-0.55, 0.55]) c.box([x + dx, lip - 0.18, z + 0.5], [0.23, 0.5, 0.4], 0x93aba6);
      c.lit([x, lip + 0.01, z + 0.61], [0.83, 0.12, 0.35], 0xa3f4ff);
      c.features.push({ kind: 'spillway', pos: [x, lip, z + 0.63] });
    }
  },
};
