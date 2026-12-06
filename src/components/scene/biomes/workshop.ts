import { VOXEL } from '../../../data/loadChunks';
import { columnToLocal } from '../voxel';
import type { BiomeSpec, Ctx } from './ctx';
import { scatter } from './ctx';
import { DIRT } from './underside';

const SAND_TOP = [0xc49a6c, 0xd8b48a, 0xe0c096];
const SANDSTONE = [0xb98a5c, 0xa8784e, 0xc49a6c];
const FURNACE_STONE = [0x7a7d85, 0x6e717a, 0x868992];
const BRICK = [0x8a4b3a, 0x6e3b2e];
const CACTUS = [0x4f8f3a, 0x3f7a2a];

const PAD = { i0: 1, i1: 4, j0: 1, j1: 4, h: 5 };
const level = (c: Ctx, i: number, j: number) => {
  const s = (i + j) / 22 + (c.noise(i, j) - 0.5) * 0.3;
  return s < 0.3 ? 2 : s < 0.55 ? 1 : 0;
};

/** Stone furnace with a glowing mouth (feature) and a brick chimney – back-left terrace, facing the viewer (+z). */
function furnace(c: Ctx) {
  const k0 = PAD.h; // first free layer above the pad
  for (let k = k0; k < k0 + 3; k++) {
    for (let i = 2; i <= 4; i++) for (let j = 2; j <= 3; j++) c.put(i, k, j, c.j(c.pick(FURNACE_STONE), 0.05));
  }
  c.grid.clear(3, k0, 3); // the mouth
  c.put(3, k0 - 1, 3, 0x2a2420); // soot on the floor of the mouth
  for (let k = k0 + 3; k < k0 + 8; k++) c.put(3, k, 2, c.j(BRICK[k % 2], 0.04));
  const [mx, mz] = columnToLocal(3, 3);
  c.features.push({ kind: 'furnaceGlow', pos: [mx, (k0 + 0.5) * VOXEL, mz - 0.11], rotY: 0 });
  const [cx, cz] = columnToLocal(3, 2);
  c.features.push({ kind: 'smoke', pos: [cx, (k0 + 8) * VOXEL + 0.05, cz] });
  c.reserveRect(1, 5, 1, 4);
}

/** Crafting workbench: a wooden block with a darker, gridded top, plus a couple of tools. */
function workbench(c: Ctx) {
  const [x, z] = columnToLocal(9.5, 8);
  const y = c.H[9][8] * VOXEL;
  c.box([x, y + 0.25, z], [1.0, 0.5, 0.5], 0x8a6a42);
  c.box([x, y + 0.525, z], [1.04, 0.05, 0.54], 0x6b4f30);
  for (const dz of [-0.15, 0, 0.15]) c.box([x, y + 0.555, z + dz], [1.0, 0.012, 0.02], 0x3d2b1a);
  for (const dx of [-0.36, -0.12, 0.12, 0.36]) c.box([x + dx, y + 0.555, z], [0.02, 0.012, 0.5], 0x3d2b1a);
  c.box([x - 0.22, y + 0.58, z + 0.08], [0.22, 0.05, 0.07], 0x4a3322, 0.3); // hammer haft
  c.box([x - 0.32, y + 0.6, z + 0.04], [0.1, 0.09, 0.08], 0x4a4e57, 0.3); // hammer head
  c.box([x + 0.28, y + 0.58, z - 0.05], [0.16, 0.06, 0.1], 0xc0392b, -0.4); // a red ledger
  c.reserveRect(9, 10, 8, 8);
}

/** 2–4 stacks of wooden crates of different heights. */
function crates(c: Ctx) {
  const stacks: [number, number, number][] = [
    [9, 2, 3],
    [10, 2, 1],
    [10, 3, 2],
  ];
  for (const [i, j, n] of stacks) {
    const [x, z] = columnToLocal(i, j);
    const y0 = c.H[i][j] * VOXEL;
    for (let s = 0; s < n; s++) {
      const jx = (c.rng() - 0.5) * 0.05;
      const jz = (c.rng() - 0.5) * 0.05;
      const yaw = (c.rng() - 0.5) * 0.3;
      const cy = y0 + 0.23 + s * 0.46;
      c.box([x + jx, cy, z + jz], 0.44, c.j(0xa8743a, 0.07), yaw);
      for (const dy of [-0.15, 0.15]) c.box([x + jx, cy + dy, z + jz], [0.47, 0.06, 0.47], 0x6b4a2f, yaw);
    }
    c.reserve(i, j);
  }
}

function cacti(c: Ctx) {
  for (const [i, j] of scatter(c, 2, 3, 1, 4, 7, 10)) {
    const h = c.H[i][j];
    const tall = 2 + (c.rng() < 0.5 ? 1 : 0);
    for (let n = 0; n < tall; n++) c.put(i, h + n, j, c.j(c.pick(CACTUS), 0.05));
    const di = c.rng() < 0.5 ? 1 : -1;
    c.grid.setIfEmpty(i + di, h + 1, j, c.j(CACTUS[1], 0.05));
    c.grid.setIfEmpty(i + di, h + 2, j, c.j(CACTUS[0], 0.05));
    c.reserve(i, j);
  }
}

export const workshop: BiomeSpec = {
  anchor: [7, 8],
  keepOut: 1,
  clearingH: 3,
  grassy: false,
  magma: [1, 1],
  height: (c, i, j) => 3 + level(c, i, j),
  shape: (c) => {
    c.flat(PAD.i0, PAD.i1, PAD.j0, PAD.j1, PAD.h);
    c.flat(9, 10, 8, 8, 3);
    c.flat(9, 10, 2, 3, 4);
  },
  top: (c, _i, _j, h) => c.j(SAND_TOP[Math.min(2, h - 3)] ?? SAND_TOP[0], 0.03),
  body: (_c, _i, _j, k) => SANDSTONE[k % 3] ?? DIRT[0],
  decorate: (c) => {
    furnace(c);
    workbench(c);
    crates(c);
    cacti(c);
  },
};
