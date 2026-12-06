import { COLUMNS as N, VOXEL } from '../../../data/loadChunks';
import { columnToLocal, type Vec3 } from '../voxel';
import { bookshelfLocal, lanternLocal, placeBoxes } from '../props';
import type { BiomeSpec } from './ctx';
import { scatter } from './ctx';
import { DIRT } from './underside';
import { pine } from './trees';

const COBBLE = [0x8a8a8a, 0x6f7272];
const MOSS_PATCH = 0x5d7a3a;
const MOSS = [0x3f6b2f, 0x4a7a35, 0x35602a];
const COURT_LO = 3;
const COURT_HI = 9;
const inCourt = (i: number, j: number) =>
  i >= COURT_LO && i <= COURT_HI && j >= COURT_LO && j <= COURT_HI && !((i === COURT_LO || i === COURT_HI) && (j === COURT_LO || j === COURT_HI));

const SHELF_I = 3;
const SHELF_JS = [4.5, 6.5, 8.5];

export const library: BiomeSpec = {
  anchor: [SHELF_I, 6.5],
  keepOut: 1,
  clearingH: 3,
  grassy: true,
  magma: [1, 1],
  height: (c, i, j) => (inCourt(i, j) ? 3 : 3 + (c.noise(i, j) > 0.62 ? 1 : 0)),
  top: (c, i, j) => (inCourt(i, j) ? (c.rng() < 0.25 ? MOSS_PATCH : c.pick(COBBLE)) : c.pick(MOSS)),
  body: (c, i, j) => (inCourt(i, j) ? 0x6f7272 : c.pick(DIRT)),
  decorate: (c) => {
    // Bookshelves side by side against the back wall (the chunk's own `bookshelf` prop is the middle one).
    SHELF_JS.forEach((jc, n) => {
      if (c.prop === 'bookshelf' && n === 1) return;
      const [x, z] = columnToLocal(SHELF_I, jc);
      c.decor.push(...placeBoxes(bookshelfLocal(n * 2 + 1), Math.PI / 2, [x, c.H[SHELF_I][Math.round(jc)] * VOXEL, z]));
    });
    c.reserveRect(2, 4, 4, 9);

    // Lectern with a floating, slowly turning open book.
    const [lx, lz] = columnToLocal(6, 6.5);
    const ly = c.H[6][7] * VOXEL;
    c.box([lx, ly + 0.28, lz], [0.2, 0.56, 0.2], 0x6b4a2f);
    c.box([lx, ly + 0.6, lz], [0.46, 0.07, 0.4], 0x7a5535);
    c.box([lx - 0.17, ly + 0.66, lz], [0.06, 0.07, 0.4], 0x5a3d27);
    c.reserveRect(5, 7, 6, 7);
    c.features.push({ kind: 'floatingBook', pos: [lx, ly + 1.02, lz] });

    // A warm lantern at the front of the courtyard (unless the prop already is one).
    if (c.prop !== 'lantern') {
      const [x, z] = columnToLocal(8, 8);
      const y = c.H[8][8] * VOXEL;
      c.decor.push(...placeBoxes(lanternLocal(), 0, [x, y, z]));
      c.features.push({ kind: 'lantern', pos: [x, y, z] });
      c.reserve(8, 8);
    }

    // Pines ring the back and sides; the front stays open to the camera.
    const crowns: Vec3[] = [];
    for (const [i, j] of scatter(c, 7, 2, 1, N - 2, 1, N - 2, (i, j) => !inCourt(i, j) && (i <= 2 || j <= 2))) {
      crowns.push(pine(c, i, j, c.rng() < 0.55));
    }
    const patches: Vec3[] = [];
    for (const [i, j] of scatter(c, 3, 3, 1, N - 2, 1, N - 2, (i, j) => !inCourt(i, j))) patches.push(c.surf(i, j));
    c.features.push({ kind: 'critters', butterflies: patches, fireflies: crowns });
  },
};
