import type { BiomeSpec } from './ctx';
import { bush, rock } from './decor';

// A timber arcade cabinet on a tournament stage, with a tiny pixel crown on the monitor.
export const arcade: BiomeSpec = {
  shape: { radius: 6.1, n: 2.8, amp: 0.62, jag: 0.03, lobes: 2, bites: 2 },
  keepOut: 1, clearingH: 3, grassy: true, magma: [0, 0],
  path: [0xb8a283, 0xa3957a],
  height: (c, i, j) => c.noise(i, j) > 0.7 ? 4 : 3,
  top: (c) => c.pick([0x6e8857, 0x79905e, 0x778a55]),
  body: (c) => c.pick([0x75563c, 0x805c43, 0x795940]),
  plan(c) {
    const pad = c.claim(5, 4, { h: 3, margin: 1, name: 'arcade stage' });
    c.setAnchor(pad ? pad.i0 + 2 : Math.round(c.shape.cx), pad ? pad.j0 + 2 : Math.round(c.shape.cz));
  },
  decorate(c) {
    const [x, y, z] = c.surf(...c.anchor);
    const ink = 0x283b40, red = 0xbf5943, oak = 0xb89265;
    c.box([x, y + 0.10, z], [2.5, 0.2, 2], oak);
    c.box([x, y + 0.59, z], [1.18, 0.78, 0.8], ink);
    c.box([x, y + 0.58, z + 0.41], [0.32, 0.39, 0.04], 0x465958);
    c.box([x, y + 0.67, z + 0.44], [0.16, 0.045, 0.02], oak);
    c.box([x, y + 1.46, z - 0.15], [1.23, 1.04, 0.66], red);
    c.box([x, y + 1.48, z + 0.2], [1.01, 0.7, 0.08], ink);
    c.lit([x, y + 1.48, z + 0.25], [0.85, 0.54, 0.035], 0x39736c);
    c.lit([x, y + 1.45, z + 0.28], [0.42, 0.1, 0.035], 0xffce79);
    for (const dx of [-0.16, 0, 0.16]) c.lit([x + dx, y + 1.55, z + 0.28], [0.1, 0.13, 0.035], 0xffce79);
    c.box([x, y + 2.01, z - 0.07], [1.37, 0.2, 0.94], oak);
    c.box([x, y + 1.02, z + 0.19], [1.36, 0.14, 1.02], red);
    c.box([x - 0.32, y + 1.17, z + 0.46], [0.09, 0.18, 0.09], ink);
    c.box([x - 0.32, y + 1.29, z + 0.46], 0.15, oak);
    for (const dx of [0.16, 0.37]) c.lit([x + dx, y + 1.11, z + 0.48], [0.12, 0.05, 0.12], 0xffbc69);
    for (const side of [-1, 1]) {
      // Two-tone side stripes keep the cabinet recognisable as the camera orbits.
      for (let step = 0; step < 3; step++) {
        c.box([x + side * 0.62, y + 1.27 + step * 0.13, z + 0.06 - step * 0.16], [0.035, 0.14, 0.18], oak);
      }
      const post = x + side * 1.08;
      c.box([post, y + 1.35, z - 0.8], [0.09, 2.3, 0.09], oak);
      c.box([post + side * 0.23, y + 2.21, z - 0.8], [0.42, 0.46, 0.08], side < 0 ? red : 0x4d8982);
    }
    for (const offset of [-0.21, 0, 0.21]) {
      c.box([x + offset, y + 1.65, z - 0.49], [0.10, 0.28, 0.04], ink);
    }
    for (const [i, j] of c.scatter(5, 2, 1)) {
      const pos = c.surf(i, j);
      if (c.rng() < 0.55) bush(c, pos, 0.8);
      else rock(c, pos, 0.7, 0x827c70);
    }
  },
};
