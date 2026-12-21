import type { BiomeSpec } from './ctx';
import { bush, rock } from './decor';

// A timber arcade cabinet on a tournament stage, with a tiny pixel crown on the monitor.
export const arcade: BiomeSpec = {
  shape: { radius: 6.1, n: 2.8, amp: 0.62, jag: 0.03, lobes: 2, bites: 2 },
  keepOut: 1, clearingH: 3, grassy: true, magma: [0, 0],
  path: [0xb8a283, 0xa3957a],
  height: (c, i, j) => c.noise(i, j) > 0.7 ? 4 : 3,
  top: (c, i, j) => c.drift([0x4fa878, 0x66b66a, 0x83c262], i, j),
  body: (_c, _i, _j, k) => (k % 2 ? 0x8a6248 : 0x7c5641),
  plan(c) {
    const pad = c.claim(5, 4, { h: 3, margin: 1, name: 'arcade stage' });
    c.setAnchor(pad ? pad.i0 + 2 : Math.round(c.shape.cx), pad ? pad.j0 + 2 : Math.round(c.shape.cz));
  },
  decorate(c) {
    const [x, y, z] = c.surf(...c.anchor);
    const ink = 0x3c335c, red = 0xf14a61, oak = 0xf1ae55;
    c.box([x, y + 0.10, z], [2.5, 0.2, 2], oak);
    c.box([x, y + 0.59, z], [1.18, 0.78, 0.8], ink);
    c.box([x, y + 0.58, z + 0.41], [0.32, 0.39, 0.04], 0x465958);
    c.box([x, y + 0.67, z + 0.44], [0.16, 0.045, 0.02], oak);
    c.box([x, y + 1.46, z - 0.15], [1.23, 1.04, 0.66], red);
    c.box([x, y + 1.48, z + 0.2], [1.01, 0.7, 0.08], ink);
    c.features.push({ kind: 'screen', pos: [x, y + 1.48, z + 0.27] });
    c.features.push({ kind: 'keeper', who: 'player', pos: [x + 0.05, y + 0.2, z + 0.93], yaw: Math.PI });
    c.features.push({ kind: 'boo', pos: [x - 0.95, y + 1.86, z - 1.55], peek: [-0.12, 0.92, 0], yaw: 0.45 });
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
    // A striped festival tent and a string of bulbs make the arcade visible from across the water.
    for (let i = -4; i <= 4; i++) {
      const dx = i * 0.38;
      const cloth = i % 2 ? 0xffefd2 : 0xdf3659;
      c.box([x + dx, y + 2.68 - Math.abs(i) * 0.088, z - 0.65], [0.38, 0.18, 1.42], cloth);
      c.box([x + dx, y + 2.53 - Math.abs(i) * 0.088, z + 0.03], [0.38, 0.18, 0.1], cloth);
      const lamp = [0xffdf69, 0xff837a, 0x69ffff][(i + 4) % 3];
      c.lit([x + dx, y + 2.40 - Math.abs(i) * 0.088, z + 0.06], 0.11, lamp);
      c.glow([x + dx, y + 2.40 - Math.abs(i) * 0.088, z + 0.14], lamp, 0.38);
    }
    c.box([x, y + 3.13, z - 0.65], [0.075, 0.94, 0.075], ink);
    c.box([x + 0.4, y + 3.42, z - 0.65], [0.76, 0.42, 0.07], 0xfeae20);
    c.box([x + 0.85, y + 3.42, z - 0.65], [0.16, 0.24, 0.07], red);
    for (const offset of [-0.21, 0, 0.21]) {
      c.box([x + offset, y + 1.65, z - 0.49], [0.10, 0.28, 0.04], ink);
    }
    // A family of wooden prize ducks on the grass in front of the cabinet.
    const prizes = c.scatter(3, 2, 1, (_, j) => j > c.anchor[1] + 1, (i, j) =>
      -Math.hypot(i - c.anchor[0], j - c.anchor[1] - 3) + c.rim(i, j) * 0.35);
    prizes.forEach(([i, j], n) => {
      c.reserve(i, j);
      const [px, py, pz] = c.surf(i, j);
      const k = n === 0 ? 1 : .68;
      const angle = [0.5, -0.42, 1.3][n];
      const part = (dx: number, dy: number, dz: number, w: number, h: number, d: number, color: number) =>
        c.box([px + k * (dx * Math.cos(angle) + dz * Math.sin(angle)), py + dy * k,
          pz + k * (dz * Math.cos(angle) - dx * Math.sin(angle))], [k * w, k * h, k * d], color, angle);
      part(0, .14, 0, .42, .28, .49, 0xffbf23);
      part(0, .39, .15, .32, .29, .31, 0xffdc42);
      part(0, .34, .37, .26, .095, .16, 0xf47720);
      part(0, .29, -.22, .27, .14, .15, 0xffd13a);
      for (const side of [-1, 1]) {
        part(.1 * side, .44, .31, .047, .06, .022, ink);
        part(.22 * side, .18, -.04, .085, .16, .28, 0xffdf5d);
      }
      if (n === 0) {
        part(0, .57, .15, .26, .09, .24, red);
        part(0, .61, .15, .17, .09, .18, red);
      }
    });
    for (const [i, j] of c.scatter(5, 2, 1)) {
      c.reserve(i, j);
      const pos = c.surf(i, j);
      if (c.rng() < 0.55) bush(c, pos, 0.8);
      else rock(c, pos, 0.7, 0x827c70);
    }
    for (const [i, j] of c.scatter(9, 1)) {
      const [px, py, pz] = c.surf(i, j);
      for (const dx of [-.1, .08]) c.sprig([px + dx, py, pz], .14 + c.rng() * .16, 0x4d9a55, c.pick([0xfffbde, 0xff8c6b, 0xffd946]));
    }
    for (const [i, j] of c.freeCells(0)) {
      const [px, py, pz] = c.surf(i, j);
      for (let q = 0; q < 2; q++) c.sprig([px + (c.rng() - .5) * .44, py, pz + (c.rng() - .5) * .44], .1 + c.rng() * .12, c.pick([0x3f9068, 0x57a860, 0x74b45a]));
    }
  },
};
