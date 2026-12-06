import type { Prop } from '../../../types/chunk';
import type { DecorBox, Feature, Vec3 } from '../voxel';

/**
 * Props are pure data now: their static parts are boxes merged into the chunk's decor geometry (one draw call
 * for the whole chunk) and their animated parts are typed `Feature`s rendered by `features/`.
 */

const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: number): DecorBox => ({
  p: [x, y, z],
  s: [sx, sy, sz],
  c,
});

/** Rotate prop-local boxes by `yaw` about the vertical axis and move them to `at` (the prop's foot). */
export function placeBoxes(boxes: DecorBox[], yaw: number, at: Vec3): DecorBox[] {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return boxes.map((b) => ({
    p: [at[0] + b.p[0] * cos + b.p[2] * sin, at[1] + b.p[1], at[2] - b.p[0] * sin + b.p[2] * cos],
    s: b.s,
    c: b.c,
    rotY: (b.rotY ?? 0) + yaw,
  }));
}

const BOOKS = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xecf0f1, 0xe67e22];
const SHELVES = [0.04, 0.36, 0.68];

/** A 1 × 1 × 1 bookshelf (open face towards +z), wood frame + varied book colours. */
export function bookshelfLocal(seed = 0): DecorBox[] {
  const out: DecorBox[] = [
    box(0, 0.5, -0.1, 1, 1, 0.08, 0x5a3d27),
    box(-0.5, 0.5, 0, 0.08, 1, 0.28, 0x6b4a2f),
    box(0.5, 0.5, 0, 0.08, 1, 0.28, 0x6b4a2f),
    box(0, 1.02, 0, 1.08, 0.08, 0.3, 0x7a5535),
  ];
  SHELVES.forEach((y, r) => {
    out.push(box(0, y, 0, 1, 0.06, 0.28, 0x7a5535));
    for (let i = 0; i < 6; i++) {
      const h = 0.17 + ((i * 7 + r * 3 + seed) % 4) * 0.025;
      out.push(box(-0.36 + i * 0.145, y + 0.03 + h / 2, 0.02, 0.11, h, 0.2, BOOKS[(i + r * 2 + seed) % BOOKS.length]));
    }
  });
  return out;
}

/** Lantern post static parts (the flickering glow + light is the `lantern` feature at y = 1.1). */
export function lanternLocal(): DecorBox[] {
  return [
    box(0, 0.06, 0, 0.3, 0.12, 0.3, 0x5d5f66),
    box(0, 0.5, 0, 0.1, 0.8, 0.1, 0x3a3d44),
    box(0, 0.94, 0, 0.3, 0.06, 0.3, 0x2d3036),
    box(0, 1.27, 0, 0.3, 0.07, 0.3, 0x2d3036),
  ];
}

const STONES: [number, number][] = [
  [0.34, 0],
  [0.24, 0.24],
  [0, 0.34],
  [-0.24, 0.24],
  [-0.34, 0],
  [-0.24, -0.24],
  [0, -0.34],
  [0.24, -0.24],
];

/** Boxes of a prop at `at` (chunk-local, standing on the surface). */
export function propBoxes(prop: Prop, at: Vec3): DecorBox[] {
  switch (prop) {
    case 'campfire':
      return placeBoxes(
        [
          ...STONES.map(([x, z], i) => box(x, 0.07, z, 0.14, 0.14, 0.14, i % 2 ? 0x8a8d94 : 0x6e7178)),
          box(0, 0.06, 0.08, 0.5, 0.11, 0.11, 0x6b4a2f),
          box(0, 0.06, -0.08, 0.5, 0.11, 0.11, 0x4a3322),
          box(0.08, 0.17, 0, 0.11, 0.11, 0.5, 0x5a3d27),
        ],
        0,
        at,
      );
    case 'anvil':
      return placeBoxes(
        [
          box(0, 0.12, 0, 0.46, 0.24, 0.46, 0x6b4a2f),
          box(0, 0.3, 0, 0.4, 0.12, 0.26, 0x2d3036),
          box(0, 0.4, 0, 0.24, 0.1, 0.2, 0x3a3d44),
          box(0, 0.51, 0, 0.6, 0.12, 0.28, 0x4a4e57),
          box(0.36, 0.5, 0, 0.16, 0.08, 0.16, 0x4a4e57),
        ],
        Math.PI / 4,
        at,
      );
    case 'bookshelf':
      // Open face towards +x (the iso camera side); biomes add neighbours along z.
      return placeBoxes(bookshelfLocal(), Math.PI / 2, at);
    case 'lantern':
      return placeBoxes(lanternLocal(), 0, at);
    case 'trophy':
      return placeBoxes([box(0, 0.1, 0, 0.5, 0.2, 0.5, 0x5a5d66)], Math.PI / 4, at);
  }
}

/** Animated / emissive parts of a prop. */
export function propFeatures(prop: Prop, at: Vec3): Feature[] {
  switch (prop) {
    case 'campfire':
      return [
        { kind: 'campfire', pos: at },
        { kind: 'smoke', pos: [at[0], at[1] + 0.5, at[2]] },
      ];
    case 'anvil':
      return [{ kind: 'anvilGlow', pos: at }];
    case 'lantern':
      return [{ kind: 'lantern', pos: at }];
    case 'trophy':
      return [{ kind: 'trophy', pos: at }];
    case 'bookshelf':
      return [];
  }
}
