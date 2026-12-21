import { VOXEL } from '../../../data/loadChunks';
import { columnToLocal, shade, type Vec3 } from '../voxel';
import type { Ctx } from './ctx';

/** Sub-voxel micro-detail builders: static boxes merged into the chunk's decor geometry, emissive ones into its glow geometry. */

export const WOOD = 0x8a6a42;
export const WOOD_DARK = 0x6b4a2f;
export const IRON = 0x4a4d55;
export const BOOKS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xecf0f1, 0xe67e22];
const LEAFS = [0x3f7a2a, 0x4f8f34, 0x5a9f3c, 0x48873a];

/** Ground direction from the islands towards the opening camera (24° off +z, see `DIR` in CameraRig). */
const VIEW: [number, number] = [Math.sin((24 * Math.PI) / 180), Math.cos((24 * Math.PI) / 180)];

/** True when a tall object at column (i, j) would stand between the opening camera and the focal point (ci, cj). */
export const hidesView = (i: number, j: number, ci: number, cj: number, radius = 8, width = 3.6) => {
  const nearer = (i - ci) * VIEW[0] + (j - cj) * VIEW[1];
  const aside = (i - ci) * VIEW[1] - (j - cj) * VIEW[0];
  return nearer > -0.7 && nearer < radius && Math.abs(aside) < width * 0.75;
};

/** World-local centre of a column, with a random sub-cell offset. */
export function spot(c: Ctx, i: number, j: number, spread = 0.2): Vec3 {
  const [x, z] = columnToLocal(i, j);
  return [x + (c.rng() - 0.5) * spread * 2, c.H[i][j] * VOXEL, z + (c.rng() - 0.5) * spread * 2];
}

/** Small rounded bush: a cluster of 4–5 leaf cubes. */
export function bush(c: Ctx, [x, y, z]: Vec3, s = 1) {
  const yaw = c.rng() * 1.5;
  c.box([x, y + 0.16 * s, z], 0.34 * s, c.j(c.pick(LEAFS), 0.08), yaw);
  c.box([x + 0.17 * s, y + 0.11 * s, z + 0.04 * s], 0.24 * s, c.j(c.pick(LEAFS), 0.08), yaw + 0.4);
  c.box([x - 0.15 * s, y + 0.1 * s, z - 0.07 * s], 0.22 * s, c.j(c.pick(LEAFS), 0.08), yaw - 0.3);
  c.box([x + 0.02 * s, y + 0.34 * s, z - 0.03 * s], 0.2 * s, c.j(c.pick(LEAFS), 0.08), yaw + 0.9);
  if (c.rng() < 0.5) c.box([x - 0.04 * s, y + 0.07 * s, z + 0.17 * s], 0.18 * s, c.j(c.pick(LEAFS), 0.08), yaw);
}

/** Mushroom: red cap with white dots, or a plainer brown one. */
export function mushroom(c: Ctx, [x, y, z]: Vec3, red = c.rng() < 0.6) {
  const s = 0.8 + c.rng() * 0.6;
  c.box([x, y + 0.05 * s, z], [0.06 * s, 0.1 * s, 0.06 * s], 0xe8e0d0);
  if (red) {
    c.box([x, y + 0.115 * s, z], [0.2 * s, 0.07 * s, 0.2 * s], 0xc0392b);
    c.box([x, y + 0.17 * s, z], [0.13 * s, 0.04 * s, 0.13 * s], 0xc0392b);
    for (const [dx, dz] of [
      [0.04, 0.03],
      [-0.05, -0.02],
      [0.0, -0.06],
    ]) {
      c.box([x + dx * s, y + 0.196 * s, z + dz * s], [0.035 * s, 0.012, 0.035 * s], 0xffffff);
    }
  } else {
    c.box([x, y + 0.115 * s, z], [0.2 * s, 0.07 * s, 0.2 * s], 0x8a6038);
    c.box([x, y + 0.165 * s, z], [0.12 * s, 0.04 * s, 0.12 * s], 0x9a7048);
  }
}

/** Little cluster of mushrooms around a point. */
export function mushrooms(c: Ctx, [x, y, z]: Vec3, n = 3) {
  for (let q = 0; q < n; q++) mushroom(c, [x + (c.rng() - 0.5) * 0.34, y, z + (c.rng() - 0.5) * 0.34]);
}

export function rock(c: Ctx, [x, y, z]: Vec3, s = 1, col = 0x7d8087) {
  const yaw = c.rng() * 3;
  c.box([x, y + 0.07 * s, z], [0.22 * s, 0.14 * s, 0.18 * s], c.j(col, 0.1), yaw);
  if (c.rng() < 0.6) c.box([x + 0.15 * s, y + 0.04 * s, z + 0.05 * s], [0.12 * s, 0.08 * s, 0.1 * s], c.j(col, 0.1), yaw + 0.8);
}

/** Barrel: dark wood with two iron bands. */
export function barrel(c: Ctx, [x, y, z]: Vec3) {
  const yaw = c.rng() * 3;
  c.box([x, y + 0.2, z], [0.32, 0.4, 0.32], c.j(0x6b4a2f, 0.06), yaw);
  for (const dy of [0.09, 0.31]) c.box([x, y + dy, z], [0.345, 0.036, 0.345], IRON, yaw);
  c.box([x, y + 0.405, z], [0.27, 0.018, 0.27], 0x4a3322, yaw);
}

/** Wooden crate (with darker straps). */
export function crate(c: Ctx, [x, y, z]: Vec3, size = 0.44, yaw = (c.rng() - 0.5) * 0.4) {
  c.box([x, y + size / 2, z], size, c.j(0xa8743a, 0.07), yaw);
  for (const dy of [-0.3, 0.3]) c.box([x, y + size / 2 + dy * size, z], [size * 1.04, 0.05, size * 1.04], 0x6b4a2f, yaw);
}

/** A stack of crates (heights vary) or barrels. */
export function stack(c: Ctx, at: Vec3, n: number, kind: 'crate' | 'barrel') {
  for (let s = 0; s < n; s++) {
    const p: Vec3 = [at[0] + (c.rng() - 0.5) * 0.04, at[1] + s * (kind === 'crate' ? 0.44 : 0.4), at[2] + (c.rng() - 0.5) * 0.04];
    if (kind === 'crate') crate(c, p);
    else barrel(c, p);
  }
}

/**
 * Post with a hook arm and a hanging warm lantern (emissive glass + a flickering additive glow sprite – no real light).
 * `yaw` points the arm.
 */
export function lanternPost(c: Ctx, [x, y, z]: Vec3, yaw = 0, h = 0.95) {
  c.box([x, y + h / 2, z], [0.08, h, 0.08], WOOD_DARK);
  c.box([x, y + 0.04, z], [0.16, 0.08, 0.16], 0x7d8087);
  const ax = Math.sin(yaw) * 0.14;
  const az = Math.cos(yaw) * 0.14;
  c.box([x + ax, y + h - 0.03, z + az], [0.06 + Math.abs(ax) * 2, 0.05, 0.06 + Math.abs(az) * 2], WOOD_DARK);
  const lx = x + ax * 2;
  const lz = z + az * 2;
  c.box([lx, y + h - 0.1, lz], [0.015, 0.1, 0.015], 0x2d3036);
  c.box([lx, y + h - 0.23, lz], [0.15, 0.025, 0.15], 0x2d3036);
  c.lit([lx, y + h - 0.16, lz], [0.1, 0.15, 0.1], 0xffd27a);
  c.box([lx, y + h - 0.075, lz], [0.15, 0.03, 0.15], 0x2d3036);
  c.glow([lx, y + h - 0.16, lz], 0xffc46b, 0.95, 0);
}

/** Stone planter with soil and a few small plants. */
export function planter(c: Ctx, [x, y, z]: Vec3, w = 0.8, d = 0.4) {
  c.box([x, y + 0.11, z], [w, 0.22, d], c.j(0x7d8087, 0.06));
  c.box([x, y + 0.235, z], [w - 0.1, 0.05, d - 0.1], 0x4a3322);
  const n = Math.max(2, Math.round(w / 0.25));
  for (let q = 0; q < n; q++) {
    const px = x + (q - (n - 1) / 2) * (w / n);
    c.box([px, y + 0.3, z + (c.rng() - 0.5) * 0.08], [0.1, 0.12, 0.1], c.j(c.pick(LEAFS), 0.1), c.rng());
    if (c.rng() < 0.5) c.box([px, y + 0.385, z], 0.06, c.pick([0xe04a4a, 0xffd23f, 0xf4f4f4, 0x9a6bd1]));
  }
}

/** A short stack of books beside shelves. */
export function bookPile(c: Ctx, [x, y, z]: Vec3) {
  const n = 3 + Math.floor(c.rng() * 3);
  for (let q = 0; q < n; q++) {
    c.box(
      [x + (c.rng() - 0.5) * 0.05, y + 0.025 + q * 0.052, z + (c.rng() - 0.5) * 0.05],
      [0.28 - q * 0.015, 0.05, 0.2],
      BOOKS[Math.floor(c.rng() * BOOKS.length)],
      (c.rng() - 0.5) * 0.9,
    );
  }
  if (c.rng() < 0.6) c.box([x + 0.2, y + 0.07, z + 0.05], [0.05, 0.2, 0.15], BOOKS[Math.floor(c.rng() * BOOKS.length)], 0.3, 0, -0.25);
}

/** Rune plate on the ground: stone slab with a glowing glyph (soft pulse) + glow sprite. */
export function runePlate(c: Ctx, [x, y, z]: Vec3, color = 0x7fe8ff, size = 0.56) {
  const yaw = c.rng() * 1.2;
  c.box([x, y + 0.025, z], [size, 0.05, size], c.j(0x666a72, 0.05), yaw);
  const t = 0.05 + 0.002;
  c.lit([x, y + t, z], [size * 0.62, 0.012, 0.05], color, yaw);
  c.lit([x, y + t, z], [0.05, 0.012, size * 0.62], color, yaw);
  c.lit([x, y + t, z], [size * 0.3, 0.014, size * 0.3], shade(color, 0.7), yaw + Math.PI / 4);
  c.glow([x, y + 0.16, z], color, 0.95, 1, 0.3);
}

/** Standing rune stone: a leaning slab with a glowing glyph on its +z face (chunk-local yaw). */
export function runeStone(c: Ctx, [x, y, z]: Vec3, yaw: number, color = 0xb48cff) {
  c.box([x, y + 0.33, z], [0.34, 0.66, 0.13], c.j(0x6a6d75, 0.05), yaw);
  c.box([x, y + 0.7, z], [0.26, 0.1, 0.11], c.j(0x6a6d75, 0.05), yaw);
  const nx = Math.sin(yaw) * 0.07;
  const nz = Math.cos(yaw) * 0.07;
  c.lit([x + nx, y + 0.36, z + nz], [0.05, 0.3, 0.012], color, yaw);
  c.lit([x + nx, y + 0.42, z + nz], [0.18, 0.05, 0.012], color, yaw);
  c.lit([x + nx, y + 0.26, z + nz], [0.1, 0.05, 0.012], shade(color, 0.8), yaw);
  c.glow([x + nx * 2, y + 0.4, z + nz * 2], color, 0.85, 1, 0.3);
}

const CRYSTAL = [0x6ff3ff, 0x3fc8e8, 0x8af6ff, 0x52d6f0];

/**
 * Cluster of elongated, tilted prism crystals (emissive cyan) jutting from a surface point. `hx, hz` = horizontal
 * direction they lean towards (outward from a cliff face / sideways on the ground); `lean` = tilt from vertical (rad;
 * > π/2 points them downwards, for the underside).
 */
export function crystals(c: Ctx, [x, y, z]: Vec3, hx: number, hz: number, lean = 0.35, n = 4, glowSprite = true) {
  const hl = Math.hypot(hx, hz) || 1;
  const baseYaw = Math.atan2(hz / hl, -hx / hl);
  for (let q = 0; q < n; q++) {
    const th = lean + (c.rng() - 0.5) * 0.7 + (q === 0 ? 0 : (c.rng() - 0.5) * 0.4);
    const psi = baseYaw + (c.rng() - 0.5) * 1.3;
    const len = (q === 0 ? 0.8 : 0.42) + c.rng() * 0.34;
    const w = 0.1 + c.rng() * 0.07;
    const dx = Math.sin(th) * -Math.cos(psi);
    const dy = Math.cos(th);
    const dz = Math.sin(th) * Math.sin(psi);
    const ox = (c.rng() - 0.5) * 0.14;
    const oz = (c.rng() - 0.5) * 0.14;
    c.lit([x + ox + (dx * len) / 2, y + (dy * len) / 2, z + oz + (dz * len) / 2], [w, len, w], c.pick(CRYSTAL), psi, 0, th);
  }
  if (glowSprite) c.glow([x + hx * 0.1, y + 0.18, z + hz * 0.1], 0x6ff3ff, 1.0, 1, 0.3);
}

/** Stone brazier: bowl on a pedestal with coals; returns the flame-base position for a `flames` feature. */
export function brazier(c: Ctx, [x, y, z]: Vec3): Vec3 {
  c.box([x, y + 0.14, z], [0.2, 0.28, 0.2], c.j(0x5d5f66, 0.05));
  c.box([x, y + 0.31, z], [0.36, 0.08, 0.36], c.j(0x6a6d75, 0.05));
  for (const [dx, dz, sx, sz] of [
    [0.17, 0, 0.05, 0.36],
    [-0.17, 0, 0.05, 0.36],
    [0, 0.17, 0.36, 0.05],
    [0, -0.17, 0.36, 0.05],
  ]) {
    c.box([x + dx, y + 0.385, z + dz], [sx, 0.07, sz], c.j(0x6a6d75, 0.05));
  }
  c.box([x, y + 0.355, z], [0.28, 0.03, 0.28], 0x241f1c);
  c.lit([x, y + 0.375, z], [0.2, 0.03, 0.2], 0xff7a22);
  c.glow([x, y + 0.6, z], 0xffa24a, 1.5, 0, 0.3);
  return [x, y + 0.42, z];
}

/** Straight fence along a row (`axis` 'i') or column ('j') of equal-height cells. */
export function fence(c: Ctx, cells: [number, number][]) {
  for (let n = 0; n < cells.length; n++) {
    const [i, j] = cells[n];
    const [x, z] = columnToLocal(i, j);
    const y = c.H[i][j] * VOXEL;
    c.box([x, y + 0.26, z], [0.1, 0.52, 0.1], WOOD_DARK);
    const nx = cells[n + 1];
    if (nx && c.H[nx[0]][nx[1]] === c.H[i][j]) {
      const [x2, z2] = columnToLocal(nx[0], nx[1]);
      const len = Math.hypot(x2 - x, z2 - z);
      const yaw = Math.atan2(x2 - x, z2 - z);
      for (const ry of [0.19, 0.4]) c.box([(x + x2) / 2, y + ry, (z + z2) / 2], [0.05, 0.06, len - 0.08], WOOD, yaw);
    }
  }
}
