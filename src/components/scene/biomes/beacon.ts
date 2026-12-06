import { VOXEL } from '../../../data/loadChunks';
import { columnToLocal } from '../voxel';
import type { BiomeSpec } from './ctx';

const PLAZA_LO = 2;
const PLAZA_HI = 9;
const inPlaza = (i: number, j: number) => i >= PLAZA_LO && i <= PLAZA_HI && j >= PLAZA_LO && j <= PLAZA_HI;
const C = 5; // pyramid centre column
const BASE = 3; // plateau height (voxels)
const IRON = [0xd8d8dc, 0xbfc2c8];
const STONE_TIER = [0x8f9299, 0x80838a];
const PLAZA = [0x5b5e66, 0x6a6d75];
const TIER_H = 2; // voxels per tier

/** An intentional monument: 5×5 iron tier → 3×3 stone tier → glass-bright beacon block, a pillar + lamp on each corner. */
export const beacon: BiomeSpec = {
  anchor: [9, 9],
  keepOut: 1,
  clearingH: BASE,
  grassy: false,
  magma: [2, 3],
  height: (c, i, j) => (inPlaza(i, j) ? BASE : BASE + (c.noise(i, j) > 0.78 ? 1 : 0)),
  top: (c, i, j) => (inPlaza(i, j) ? PLAZA[(i + j) % 2] : c.rng() < 0.5 ? 0x62656c : 0x575a61),
  body: (c) => (c.rng() < 0.5 ? 0x5d5f66 : 0x6a6c73),
  decorate: (c) => {
    for (let k = BASE; k < BASE + TIER_H; k++) {
      for (let i = C - 2; i <= C + 2; i++) for (let j = C - 2; j <= C + 2; j++) c.put(i, k, j, c.j(IRON[(i + j + k) % 2], 0.02));
    }
    for (let k = BASE + TIER_H; k < BASE + 2 * TIER_H; k++) {
      for (let i = C - 1; i <= C + 1; i++) for (let j = C - 1; j <= C + 1; j++) c.put(i, k, j, c.j(STONE_TIER[(i + j + k) % 2], 0.03));
    }
    const BLOCK = BASE + 2 * TIER_H;
    c.put(C, BLOCK, C, 0xa6f0ff, { glow: true });
    // Corner pillars of the bottom tier, topped with warm glowing caps.
    for (const [i, j] of [
      [C - 2, C - 2],
      [C - 2, C + 2],
      [C + 2, C - 2],
      [C + 2, C + 2],
    ]) {
      c.put(i, BASE + TIER_H, j, c.j(0x7d7f86, 0.03));
      c.put(i, BASE + TIER_H + 1, j, 0xffd27a, { glow: true });
    }
    c.reserveRect(C - 3, C + 3, C - 3, C + 3);
    const [x, z] = columnToLocal(C, C);
    c.features.push({ kind: 'beam', pos: [x, (BLOCK + 1) * VOXEL, z] });
  },
};
