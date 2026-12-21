import { VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type Vec3 } from '../voxel';
import { cellKey, type BiomeSpec, type Ctx, type Rect } from './ctx';
import { DIRT } from './underside';
import { birch, bushyTree, oak, roundTree, tallTree } from './trees';
import { WOOD_DARK, bush, fence, lanternPost, mushrooms, rock, spot } from './decor';

const TOPS = [0x78b04a, 0x8cc04e, 0xa3cd55];
const PATH = [0xc7a878, 0xbd9d6e, 0xd0b283, 0xc2a373];
const BED = 0x7a6a4a;
const WATER = 0x3d7fa6;
const FLOWERS = [0xf0605a, 0xffd23f, 0xfff6e4, 0xb58be8, 0xff9a5c];
const BLADES = [0x5f9a3c, 0x74b045, 0x8cc04e];
const PLANK = 0xefbd80;
const LOG = 0x5e3f26;
const ROOF = 0xdc4937;
const SHORE_H = 4;
/** Floor height (voxels) of the cottage: a block above the clearing, so its windows sit at head height, not ankle height. */
const COTTAGE_H = 4;

type Side = 'E' | 'W' | 'S' | 'N';
interface PlainsState {
  cot: Rect | null;
  door: { side: Side; cell: [number, number]; out: [number, number] } | null;
  pond: Rect | null;
  bite: [number, number] | null;
}
const st = (c: Ctx) => c.state as unknown as PlainsState;
const inRect = (r: Rect, i: number, j: number) => i >= r.i0 && i < r.i0 + r.w && j >= r.j0 && j < r.j0 + r.d;
const rectDist = (r: Rect, i: number, j: number) => Math.max(r.i0 - i, i - (r.i0 + r.w - 1), r.j0 - j, j - (r.j0 + r.d - 1), 0);
const isPond = (c: Ctx, i: number, j: number) => {
  const s = st(c);
  return !!s.pond && inRect(s.pond, i, j) && !(s.bite && s.bite[0] === i && s.bite[1] === j);
};

const NORMAL: Record<Side, [number, number]> = { E: [1, 0], W: [-1, 0], S: [0, 1], N: [0, -1] };

/** The cottage's walls, roof, door, windows and chimney (3 × 4 columns, voxels + sub-voxel details). */
function cottage(c: Ctx, r: Rect, doorSide: Side, door: [number, number]) {
  const k0 = COTTAGE_H;
  const y0 = k0 * VOXEL;
  const { i0, j0, w, d } = r;
  const ring = (i: number, j: number) => i === i0 || i === i0 + w - 1 || j === j0 || j === j0 + d - 1;
  const corner = (i: number, j: number) => (i === i0 || i === i0 + w - 1) && (j === j0 || j === j0 + d - 1);
  for (let i = i0; i < i0 + w; i++) {
    for (let j = j0; j < j0 + d; j++) {
      if (ring(i, j)) {
        for (let k = k0; k < k0 + 3; k++) {
          c.put(i, k, j, corner(i, j) ? c.j(LOG, 0.06) : c.j(PLANK, k % 2 ? 0.04 : 0.09));
        }
      }
      c.put(i, k0 + 3, j, c.j(ROOF, 0.06));
    }
  }
  // Gable ridge along the longer axis.
  const alongJ = d >= w;
  const mids = (n: number, o: number) => (n % 2 ? [o + (n - 1) / 2] : [o + n / 2 - 1, o + n / 2]);
  for (let i = i0; i < i0 + w; i++) {
    for (let j = j0; j < j0 + d; j++) {
      const onRidge = alongJ ? mids(w, i0).includes(i) : mids(d, j0).includes(j);
      if (onRidge) c.put(i, k0 + 4, j, c.j(0xf46c3e, 0.05));
    }
  }
  const [cx, cz] = columnToLocal(i0 + (w - 1) / 2, j0 + (d - 1) / 2);
  c.box([cx, y0 + 0.035 + 3 * VOXEL, cz], [w * VOXEL + 0.3, 0.07, d * VOXEL + 0.3], 0x963645); // eaves

  // The little mill drives the homestead. The spindle projects beyond the front eaves.
  const face = cz + d * VOXEL / 2;
  const hub = y0 + 2.38;
  c.box([cx, hub - 0.32, face - 0.19], [0.42, 1.05, 0.43], 0xffd69b);
  c.box([cx, hub + 0.22, face - 0.19], [0.58, 0.12, 0.56], ROOF);
  c.box([cx, hub, face + 0.15], [0.18, 0.18, 0.55], LOG);
  c.features.push({ kind: 'mill', pos: [cx, hub, face + 0.4] });

  // Door: a recessed opening with a plank door set back into it.
  const [dx, dz] = columnToLocal(door[0], door[1]);
  const [nx, nz] = NORMAL[doorSide];
  c.grid.clear(door[0], k0, door[1]);
  c.grid.clear(door[0], k0 + 1, door[1]);
  const dw = nx !== 0 ? [0.07, 0.86, 0.36] : [0.36, 0.86, 0.07];
  c.box([dx - nx * 0.1, y0 + 0.43, dz - nz * 0.1], dw as Vec3, 0x4a2f1c);
  c.box([dx - nx * 0.1 + nx * 0.045 - nz * 0.1, y0 + 0.42, dz - nz * 0.1 + nz * 0.045 + nx * 0.1], 0.04, 0xe6b422); // knob
  c.box([dx + nx * 0.2, y0 + 0.02, dz + nz * 0.2], nx !== 0 ? [0.22, 0.04, 0.46] : [0.46, 0.04, 0.22], 0x7d8087); // step
  // Windows on the other walls (warm glass, brighter at night, with a glow sprite).
  const windows: { cell: [number, number]; side: Side }[] = [];
  const sides: Side[] = (['E', 'W', 'S', 'N'] as Side[]).filter((s) => s !== doorSide);
  for (const side of sides) {
    const horizontal = side === 'E' || side === 'W';
    const len = horizontal ? d : w;
    if (len < 3 && windows.length >= 2) continue;
    const mid = Math.floor(len / 2) - (len % 2 === 0 && c.rng() < 0.5 ? 1 : 0);
    const cell: [number, number] =
      side === 'E' ? [i0 + w - 1, j0 + mid] : side === 'W' ? [i0, j0 + mid] : side === 'S' ? [i0 + mid, j0 + d - 1] : [i0 + mid, j0];
    if (windows.length < 3) windows.push({ cell, side });
  }
  for (const { cell, side } of windows) {
    const [wx, wz] = columnToLocal(cell[0], cell[1]);
    const [wnx, wnz] = NORMAL[side];
    const wy = y0 + VOXEL * 1.5;
    const gx = wx + wnx * 0.26;
    const gz = wz + wnz * 0.26;
    const size: Vec3 = wnx !== 0 ? [0.03, 0.26, 0.26] : [0.26, 0.26, 0.03];
    c.lit([gx, wy, gz], size, 0xffd27a);
    // Window mullions and a shallow planter beneath each sill.
    c.box([gx + wnx * .02, wy, gz + wnz * .02], wnx ? [.035, .28, .025] : [.025, .28, .035], WOOD_DARK);
    c.box([gx + wnx * .06, wy - .26, gz + wnz * .06], wnx ? [.18, .14, .46] : [.46, .14, .18], 0x9d4831);
    for (const d of [-1, 0, 1]) {
      const fx = gx + wnx * .1 + wnz * d * .14, fz = gz + wnz * .1 + wnx * d * .14;
      c.box([fx, wy - .15, fz], .12, 0x578932);
      c.box([fx, wy - .07, fz], .075, d === 0 ? 0xffc64d : 0xff5371);
    }
    const frame = 0.035;
    c.box([gx, wy + 0.15, gz], wnx !== 0 ? [0.05, frame, 0.34] : [0.34, frame, 0.05], WOOD_DARK);
    c.box([gx, wy - 0.15, gz], wnx !== 0 ? [0.06, frame * 1.4, 0.38] : [0.38, frame * 1.4, 0.06], WOOD_DARK);
    c.box([gx - wnz * 0.17, wy, gz + wnx * 0.17], wnx !== 0 ? [0.05, 0.3, 0.035] : [0.035, 0.3, 0.05], WOOD_DARK);
    c.box([gx + wnz * 0.17, wy, gz - wnx * 0.17], wnx !== 0 ? [0.05, 0.3, 0.035] : [0.035, 0.3, 0.05], WOOD_DARK);
    c.glow([gx + wnx * 0.14, wy, gz + wnz * 0.14], 0xffc46b, 0.85, 0, 0.18);
  }
  // Chimney on a back corner, with smoke.
  const corners: [number, number][] = [
    [i0, j0],
    [i0 + w - 1, j0],
    [i0, j0 + d - 1],
    [i0 + w - 1, j0 + d - 1],
  ];
  const [ci, cj] = corners.reduce((a, b) => (a[0] + a[1] < b[0] + b[1] ? a : b));
  for (let k = k0 + 4; k < k0 + 7; k++) c.put(ci, k, cj, c.j(k % 2 ? 0x8a8d94 : 0x7a7d85, 0.05));
  const [hx, hz] = columnToLocal(ci, cj);
  c.box([hx, (k0 + 7) * VOXEL + 0.03, hz], [0.62 * VOXEL * 2 - 0.2, 0.06, 0.62 * VOXEL * 2 - 0.2], 0x5d5f66);
  c.features.push({ kind: 'smoke', pos: [hx, (k0 + 7) * VOXEL + 0.08, hz], scale: 1.1 });
  // Someone small thinks the chimney is a very good hiding place.
  c.features.push({ kind: 'boo', pos: [hx, (k0 + 6) * VOXEL - 0.1, hz], peek: [0, 0.62, 0], yaw: 0.5 });
}

export const plains: BiomeSpec = {
  shape: { n: 2.1, amp: 0.9, jag: 0.03, lobes: 3, bites: 3 },
  keepOut: 1,
  clearingH: 3,
  grassy: true,
  magma: [0, 0],
  path: PATH,
  height: (c, i, j) => {
    const n = c.noise(i, j);
    return 3 + (n > 0.62 ? 1 : 0);
  },
  plan: (c) => {
    const s = st(c);
    s.cot = null;
    s.door = null;
    s.pond = null;
    s.bite = null;
    // The cottage sits towards the back of the island (away from the iso camera) so it never hides the campfire.
    const horiz = c.rng() < 0.5;
    const cot = c.claim(horiz ? 4 : 3, horiz ? 3 : 4, { name: 'cottage', margin: 2, apron: 1, h: COTTAGE_H, prefer: (ci, cj) => -(ci + cj) * 0.4 - Math.hypot(ci - c.shape.cx, cj - c.shape.cz) * 0.15 });
    s.cot = cot;
    const rc: [number, number] = cot ? [cot.i0 + (cot.w - 1) / 2, cot.j0 + (cot.d - 1) / 2] : [c.shape.cx - 2, c.shape.cz - 2];
    // Sunken pond with a raised shore. The shore rings the pond, so it must stay off the clearing, the cottage and the
    // landing forecourts (`clear: 1`) or it would wall off a path; on crowded islands a smaller pond is used instead.
    let pond: Rect | null = null;
    for (const [w, d] of [[3, 2], [2, 3], [3, 3], [2, 2]] as const) {
      pond = c.claim(w, d, {
        name: w === 2 && d === 2 ? 'pond' : undefined,
        margin: 3,
        floor: 2,
        apron: 2,
        clear: 1,
        h: SHORE_H - 1,
        prefer: (ci, cj) => Math.hypot(ci - rc[0], cj - rc[1]) * 0.25 + (cj - ci) * 0.12,
      });
      if (pond) break;
    }
    s.pond = pond;
    if (pond) {
      // A 3 × 3 pond gets one dry corner (a little bite of shore) so it does not read as a square.
      const cornerPick =
        pond.w === 3 && pond.d === 3
          ? ([
              [pond.i0, pond.j0],
              [pond.i0 + 2, pond.j0],
              [pond.i0, pond.j0 + 2],
              [pond.i0 + 2, pond.j0 + 2],
            ][Math.floor(c.rng() * 4)] as [number, number])
          : null;
      s.bite = cornerPick;
      for (let i = pond.i0 - 1; i <= pond.i0 + pond.w; i++) {
        for (let j = pond.j0 - 1; j <= pond.j0 + pond.d; j++) {
          if (!c.inside(i, j) || (inRect(pond, i, j) && !(cornerPick && cornerPick[0] === i && cornerPick[1] === j))) continue;
          c.H[i][j] = SHORE_H;
          c.solid.add(cellKey(i, j));
        }
      }
    }
    // Campfire clearing: central, a few steps in front of the cottage.
    const anc = c.claim(3, 3, {
      name: 'campfire clearing',
      margin: 2,
      apron: 1,
      h: 3,
      prefer: (ci, cj) => -Math.abs(Math.hypot(ci - rc[0], cj - rc[1]) - 4.6) - Math.hypot(ci - c.shape.cx, cj - c.shape.cz) * 0.25,
    });
    if (anc) c.setAnchor(anc.i0 + 1, anc.j0 + 1);
    else c.setAnchor(Math.round(c.shape.cx), Math.round(c.shape.cz));
    const [ai, aj] = c.anchor;
    if (cot) {
      const dx = ai - rc[0];
      const dz = aj - rc[1];
      const side: Side = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'E' : 'W') : dz > 0 ? 'S' : 'N';
      const cell: [number, number] =
        side === 'E' ? [cot.i0 + cot.w - 1, cot.j0 + Math.floor(cot.d / 2)] : side === 'W' ? [cot.i0, cot.j0 + Math.floor(cot.d / 2)] : side === 'S' ? [cot.i0 + Math.floor(cot.w / 2), cot.j0 + cot.d - 1] : [cot.i0 + Math.floor(cot.w / 2), cot.j0];
      const [nx, nz] = NORMAL[side];
      s.door = { side, cell, out: [cell[0] + nx, cell[1] + nz] };
    }
    // The path leaves from the raised cottage floor (at most one step down), so the door never sits on a ledge.
    return s.door ? [[s.door.out, [ai, aj], COTTAGE_H]] : undefined;
  },
  relief: (c) => {
    // Two gentle hills / plateaus away from the paths (1–2 voxels, stepped).
    const spots = c.scatter(2, 5, 3, undefined, (i, j) => Math.hypot(i - c.shape.cx, j - c.shape.cz) * 0.4);
    spots.forEach(([i, j], n) => c.hill(i, j, 1.9 + c.rng() * 0.8, n === 0 ? 2 : 1, TOPS));
  },
  top: (c, i, j) => (isPond(c, i, j) ? BED : c.drift(TOPS, i, j)),
  body: (_c, _i, _j, k) => DIRT[k % 2],
  decorate: (c) => {
    const s = st(c);
    // Pond water fills the hollow up to just below the shore.
    if (s.pond) {
      for (let i = s.pond.i0 - 1; i <= s.pond.i0 + s.pond.w; i++) {
        for (let j = s.pond.j0 - 1; j <= s.pond.j0 + s.pond.d; j++) if (isPond(c, i, j)) c.put(i, SHORE_H - 1, j, WATER, { water: true });
      }
      // A few reeds / stones on the shore, a short fence on the near side.
      const row: [number, number][] = [];
      for (let i = s.pond.i0 - 1; i <= s.pond.i0 + s.pond.w; i++) {
        const j = s.pond.j0 + s.pond.d;
        if (c.inside(i, j) && !c.pathSet.has(cellKey(i, j)) && c.H[i][j] === SHORE_H) row.push([i, j]);
        else if (row.length < 3) row.length = 0;
      }
      if (row.length >= 3) fence(c, row);
      for (const [i, j] of [
        [s.pond.i0 - 1, s.pond.j0 + 1],
        [s.pond.i0 + s.pond.w, s.pond.j0],
      ]) {
        if (c.inside(i, j) && !c.pathSet.has(cellKey(i, j)) && c.H[i][j] === SHORE_H) rock(c, spot(c, i, j, 0.12), 0.9, 0x8a8d94);
      }
    }
    if (s.cot && s.door) cottage(c, s.cot, s.door.side, s.door.cell);

    // Loft tiles and timber trim give the red mill a readable silhouette from behind, too.
    if (s.cot) {
      const { i0, j0, w, d } = s.cot;
      const [x, z] = columnToLocal(i0 + (w - 1) / 2, j0 + (d - 1) / 2);
      for (const side of [-1, 1]) {
        const fx = x + side * (w * VOXEL / 2 + .015);
        const fz = z + side * (d * VOXEL / 2 + .015);
        c.box([fx, 3.38, z], [.06, .1, d * VOXEL], WOOD_DARK);
        c.box([x, 3.38, fz], [w * VOXEL, .1, .06], WOOD_DARK);
        c.box([fx, 2.08, z], [.065, .15, d * VOXEL], WOOD_DARK);
        c.box([x, 2.08, fz], [w * VOXEL, .15, .065], WOOD_DARK);
      }
    }

    // Campfire seats.
    const [lx, lz] = columnToLocal(c.anchor[0], c.anchor[1]);
    const ay = c.H[Math.round(c.anchor[0])][Math.round(c.anchor[1])] * VOXEL;
    c.box([lx - 0.78, ay + 0.1, lz + 0.1], [0.2, 0.2, 0.62], 0x6b4a2f, 0.15);
    c.box([lx + 0.3, ay + 0.1, lz + 0.78], [0.62, 0.2, 0.2], 0x5a3d27, 0.1);

    // Hanging lanterns on posts along the winding paths.
    const lanes = [...c.paths].filter((p) => p.length > 5).sort((a, b) => b.length - a.length);
    let lanterns = 0;
    const lamps = new Set<string>();
    for (let n = 0; n < lanes.length * 2 && lanterns < 3; n++) {
      const p = lanes[n % lanes.length];
      const [pi, pj] = p[Math.floor(p.length * (n < lanes.length ? 0.35 : 0.7))];
      const nb = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][])
        .map(([di, dj]) => [pi + di, pj + dj] as [number, number])
        .find(([a, b]) => c.inside(a, b) && !c.pathSet.has(cellKey(a, b)) && !c.solid.has(cellKey(a, b)) && c.rim(a, b) >= 2 && !lamps.has(cellKey(a, b)));
      if (!nb) continue;
      lanternPost(c, spot(c, nb[0], nb[1], 0.04), Math.atan2(pi - nb[0], pj - nb[1]));
      c.reserve(nb[0], nb[1]);
      lamps.add(cellKey(nb[0], nb[1]));
      lanterns++;
    }

    // Varied trees: round, tall, bushy, birch and the classic oaks; kept clear of the cottage and the clearing.
    const crowns: Vec3[] = [];
    const planted: [number, number][] = [];
    // Never plant in front of the cottage (towards the iso camera at +x +z) – it would hide the door and windows.
    const cc: [number, number] = s.cot ? [s.cot.i0 + (s.cot.w - 1) / 2, s.cot.j0 + (s.cot.d - 1) / 2] : [0, 0];
    const hides = (i: number, j: number) => !!s.cot && i + j - (cc[0] + cc[1]) > -1 && Math.abs((i - cc[0]) - 0.44 * (j - cc[1])) < 4 && Math.hypot(i - cc[0], j - cc[1]) < 11;
    const ok = (i: number, j: number) => (!s.cot || (rectDist(s.cot, i, j) >= 3 && !hides(i, j))) && !planted.some(([a, b]) => Math.max(Math.abs(a - i), Math.abs(b - j)) < 3);
    const makers: ((i: number, j: number) => Vec3)[] = [
      (i, j) => birch(c, i, j),
      (i, j) => roundTree(c, i, j),
      (i, j) => tallTree(c, i, j),
      (i, j) => birch(c, i, j),
      (i, j) => bushyTree(c, i, j),
      (i, j) => birch(c, i, j),
      (i, j) => oak(c, i, j, 2 + (c.rng() < 0.5 ? 1 : 0), 1),
      (i, j) => roundTree(c, i, j),
    ];
    for (const make of makers) {
      const cand = c.freeCells(2, ok).sort((a, b) => c.rim(a[0], a[1]) - c.rim(b[0], b[1]) + (c.rng() - 0.5) * 3)[0];
      if (!cand) break;
      planted.push(cand);
      crowns.push(make(cand[0], cand[1]));
    }

    // Understorey: bushes, mushrooms, rocks and flower patches.
    for (const [i, j] of c.scatter(6, 2, 1)) {
      bush(c, spot(c, i, j, 0.15), 0.9 + c.rng() * 0.4);
      c.reserve(i, j);
    }
    for (const [i, j] of c.scatter(4, 3, 1)) {
      mushrooms(c, spot(c, i, j, 0.1), 2 + Math.floor(c.rng() * 3));
      c.reserve(i, j);
    }
    for (const [i, j] of c.scatter(2, 3, 1)) {
      rock(c, spot(c, i, j, 0.12), 0.8 + c.rng() * 0.5);
      c.reserve(i, j);
    }
    const butterflies: Vec3[] = [];
    for (const [si, sj] of c.scatter(4, 4, 1)) {
      const [px, pz] = columnToLocal(si, sj);
      butterflies.push([px, c.H[si][sj] * VOXEL, pz]);
      const count = 8 + Math.floor(c.rng() * 5);
      for (let n = 0; n < count; n++) {
        const i = Math.round(si + (c.rng() - 0.5) * 3.4);
        const j = Math.round(sj + (c.rng() - 0.5) * 3.4);
        if (c.blocked(i, j) || c.rim(i, j) < 1) continue;
        const [x, z] = columnToLocal(i, j);
        c.sprig([x + (c.rng() - 0.5) * 0.36, c.H[i][j] * VOXEL, z + (c.rng() - 0.5) * 0.36], 0.12 + c.rng() * 0.14, BLADES[0], FLOWERS[(si + n) % 3 ? si % FLOWERS.length : Math.floor(c.rng() * FLOWERS.length)]);
      }
    }
    // Loose grass over everything the paths leave alone, thicker towards the rim.
    for (let i = 0; i < c.H.length; i++) {
      for (let j = 0; j < c.H.length; j++) {
        if (!c.inside(i, j) || c.pathSet.has(cellKey(i, j)) || c.solid.has(cellKey(i, j)) || c.grid.top(i, j) !== c.H[i][j]) continue;
        const n = Math.floor(c.rng() * (c.rim(i, j) < 2.5 ? 3.4 : 2.2));
        const [x, y, z] = c.surf(i, j);
        for (let q = 0; q < n; q++) c.sprig([x + (c.rng() - 0.5) * 0.44, y, z + (c.rng() - 0.5) * 0.44], 0.1 + c.rng() * 0.13, c.pick(BLADES));
      }
    }
    // A ginger cat has claimed the warm side of the fire; ducks have claimed the pond.
    const [ai, aj] = c.anchor.map(Math.round);
    const warm = ([[2, 0], [2, 1], [0, -2], [1, 2], [-2, 0], [-1, 2], [-2, -1]] as const).find(
      ([di, dj]) => c.rim(ai + di, aj + dj) > 1.5 && c.H[ai + di][aj + dj] === c.H[ai][aj] && c.grid.top(ai + di, aj + dj) === c.H[ai][aj],
    );
    if (warm) c.features.push({ kind: 'keeper', who: 'cat', pos: [lx + warm[0] * 0.44, ay, lz + warm[1] * 0.44], yaw: Math.atan2(-warm[0], -warm[1]) + 0.7 });
    if (s.pond) {
      const [px, pz] = columnToLocal(s.pond.i0 + (s.pond.w - 1) / 2, s.pond.j0 + (s.pond.d - 1) / 2);
      c.features.push({ kind: 'keeper', who: 'ducks', pos: [px, (SHORE_H - 1 + 0.84) * VOXEL, pz], yaw: 0, range: Math.min(s.pond.w, s.pond.d) * VOXEL * 0.5 - 0.3 });
    }
    c.features.push({ kind: 'critters', butterflies, fireflies: crowns });
  },
};
