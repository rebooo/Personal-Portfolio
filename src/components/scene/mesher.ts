import * as THREE from 'three';
import { COLUMNS, VOXEL } from '../../data/loadChunks';
import { CELL_EMPTY, CELL_GLOW, CELL_SOLID, CELL_WATER, KMAX, KMIN, type DecorBox, type Vec3, type VoxelGrid } from './voxel';

interface FaceDef {
  n: [number, number, number];
  u: [number, number, number];
  v: [number, number, number];
}

/** u × v = n, corners (0,0) (1,0) (1,1) (0,1) wind counter-clockwise seen from outside. */
const FACES: FaceDef[] = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
];
const CORNERS: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/** Vertex brightness for 0..3 occluding neighbours (classic voxel ambient occlusion). */
const AO = [0.58, 0.75, 0.88, 1];
/** Water surface sits a little below the rim of its basin. */
const WATER_TOP = 0.84;

const colorCache = new Map<number, [number, number, number]>();
const tmpColor = new THREE.Color();
/** Linear-working-space RGB of an sRGB hex colour (what `vertexColors` expects). */
export function linearRGB(hex: number): [number, number, number] {
  let c = colorCache.get(hex);
  if (!c) {
    tmpColor.setHex(hex);
    c = [tmpColor.r, tmpColor.g, tmpColor.b];
    colorCache.set(hex, c);
  }
  return c;
}

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  centre: number[] = [];
  phase: number[] = [];
  /** Painted-surface data of the opaque voxels: face uv (v = up on side faces), open edges, and the turf overhead. */
  uv: number[] = [];
  rim: number[] = [];
  turf: number[] = [];
  idx: number[] = [];
  vertexCount = 0;

  build(withGlowAttrs: boolean): THREE.BufferGeometry | null {
    if (this.vertexCount === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    if (withGlowAttrs) {
      g.setAttribute('aCentre', new THREE.BufferAttribute(new Float32Array(this.centre), 3));
      g.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(this.phase), 2));
    }
    if (this.rim.length) {
      g.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
      g.setAttribute('aRim', new THREE.BufferAttribute(new Uint8Array(this.rim), 4));
      g.setAttribute('aTurf', new THREE.BufferAttribute(new Float32Array(this.turf), 4));
    }
    g.setIndex(
      this.vertexCount > 65535
        ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1)
        : new THREE.BufferAttribute(new Uint16Array(this.idx), 1),
    );
    g.computeBoundingSphere();
    return g;
  }
}

/** Grass, moss and leaves: anything green enough to hang over the edge of what it grows on. */
const isTurf = ([r, g, b]: [number, number, number]) => g > r * 1.12 && g > b * 1.3;

export interface MeshedGrid {
  solid: THREE.BufferGeometry | null;
  glow: THREE.BufferGeometry | null;
  water: THREE.BufferGeometry | null;
}

/**
 * Face-culled mesher: ONE geometry for the opaque voxels (per-vertex colour with ambient occlusion, flat
 * normals), ONE for the emissive voxels (lava / magma / glowing caps) and ONE translucent water geometry.
 * Only faces whose neighbouring cell is empty are emitted (opaque voxels also show their face towards water).
 */
export function meshGrid(grid: VoxelGrid): MeshedGrid {
  const solid = new Builder();
  const glow = new Builder();
  const water = new Builder();
  const half = COLUMNS / 2;

  for (let k = KMIN; k <= KMAX; k++) {
    for (let j = 0; j < COLUMNS; j++) {
      for (let i = 0; i < COLUMNS; i++) {
        const cls = grid.cls[grid.idx(i, k, j)];
        if (cls === CELL_EMPTY) continue;
        const hex = grid.col[grid.idx(i, k, j)];
        const [r, g, b] = linearRGB(hex);
        const out = cls === CELL_SOLID ? solid : cls === CELL_GLOW ? glow : water;

        for (const f of FACES) {
          const ni = i + f.n[0];
          const nk = k + f.n[1];
          const nj = j + f.n[2];
          const nc = grid.kind(ni, nk, nj);
          const visible =
            cls === CELL_SOLID ? nc === CELL_EMPTY || nc === CELL_WATER : cls === CELL_GLOW ? nc === CELL_EMPTY || nc === CELL_WATER : nc === CELL_EMPTY;
          if (!visible) continue;

          const ao = [1, 1, 1, 1];
          if (cls === CELL_SOLID) {
            for (let c = 0; c < 4; c++) {
              const du = CORNERS[c][0] ? 1 : -1;
              const dv = CORNERS[c][1] ? 1 : -1;
              const s1 = grid.opaque(ni + f.u[0] * du, nk + f.u[1] * du, nj + f.u[2] * du) ? 1 : 0;
              const s2 = grid.opaque(ni + f.v[0] * dv, nk + f.v[1] * dv, nj + f.v[2] * dv) ? 1 : 0;
              const cr = grid.opaque(
                ni + f.u[0] * du + f.v[0] * dv,
                nk + f.u[1] * du + f.v[1] * dv,
                nj + f.u[2] * du + f.v[2] * dv,
              )
                ? 1
                : 0;
              ao[c] = AO[s1 && s2 ? 0 : 3 - (s1 + s2 + cr)];
            }
          }

          const base = out.vertexCount;
          // Side faces store their uv with v pointing up, whichever way the face winds.
          const swap = f.u[1] !== 0;
          const open = (axis: [number, number, number], s: number) => (grid.opaque(i + axis[0] * s, k + axis[1] * s, j + axis[2] * s) ? 0 : 1);
          const rim = swap
            ? [open(f.v, -1), open(f.v, 1), open(f.u, -1), open(f.u, 1)]
            : [open(f.u, -1), open(f.u, 1), open(f.v, -1), open(f.v, 1)];
          let turf: [number, number, number, number] = [0, 0, 0, 0];
          if (cls === CELL_SOLID && f.n[1] === 0 && grid.kind(i, k + 1, j) === CELL_SOLID) {
            const over = linearRGB(grid.col[grid.idx(i, k + 1, j)]);
            // Only where the turf's own side is exposed too, so nothing drips out of a buried seam.
            if (isTurf(over) && !isTurf([r, g, b]) && !grid.opaque(ni, nk + 1, nj)) turf = [...over, 1];
          }
          for (let c = 0; c < 4; c++) {
            if (cls === CELL_SOLID) {
              out.uv.push(swap ? CORNERS[c][1] : CORNERS[c][0], swap ? CORNERS[c][0] : CORNERS[c][1]);
              out.rim.push(...rim);
              out.turf.push(...turf);
            }
            const a = CORNERS[c][0];
            const bb = CORNERS[c][1];
            const px = i + (f.n[0] > 0 ? 1 : 0) + a * f.u[0] + bb * f.v[0];
            let py = k + (f.n[1] > 0 ? 1 : 0) + a * f.u[1] + bb * f.v[1];
            const pz = j + (f.n[2] > 0 ? 1 : 0) + a * f.u[2] + bb * f.v[2];
            if (cls === CELL_WATER && py === k + 1) py = k + WATER_TOP;
            out.pos.push((px - half) * VOXEL, py * VOXEL, (pz - half) * VOXEL);
            out.nor.push(f.n[0], f.n[1], f.n[2]);
            out.col.push(r * ao[c], g * ao[c], b * ao[c]);
            if (cls === CELL_GLOW) {
              out.centre.push((i + 0.5 - half) * VOXEL, (k + 0.5) * VOXEL, (j + 0.5 - half) * VOXEL);
              const ph = grid.phase[grid.idx(i, k, j)];
              if (Number.isNaN(ph)) out.phase.push(0, 0);
              else out.phase.push(ph, 1);
            }
          }
          // Flip the diagonal so the brighter AO pair is shared (avoids the classic anisotropy artefact).
          if (ao[0] + ao[2] < ao[1] + ao[3]) out.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
          else out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
          out.vertexCount += 4;
        }
      }
    }
  }
  return { solid: solid.build(false), glow: glow.build(true), water: water.build(false) };
}

/**
 * Merge many small boxes into ONE vertex-coloured geometry (flat normals). `extras` adds a per-box
 * `aSway` (vec2) attribute (used by the hanging vines).
 */
export function boxesGeometry(boxes: readonly DecorBox[], extras?: readonly [number, number][]): THREE.BufferGeometry | null {
  if (boxes.length === 0) return null;
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const sway: number[] = [];
  const idx: number[] = [];
  let vc = 0;
  boxes.forEach((bx, bi) => {
    const [r, g, b] = linearRGB(bx.c);
    const cos = Math.cos(bx.rotY ?? 0);
    const sin = Math.sin(bx.rotY ?? 0);
    const cxr = Math.cos(bx.rotX ?? 0);
    const sxr = Math.sin(bx.rotX ?? 0);
    const czr = Math.cos(bx.rotZ ?? 0);
    const szr = Math.sin(bx.rotZ ?? 0);
    // Tilt about x, then z (box-local), then yaw about y: x' = x cos + z sin, z' = -x sin + z cos.
    const xf = (x: number, y: number, z: number): Vec3 => {
      const y1 = y * cxr - z * sxr;
      const z1 = y * sxr + z * cxr;
      const x2 = x * czr - y1 * szr;
      const y2 = x * szr + y1 * czr;
      return [x2 * cos + z1 * sin, y2, -x2 * sin + z1 * cos];
    };
    for (const f of FACES) {
      const n = xf(f.n[0], f.n[1], f.n[2]);
      for (let c = 0; c < 4; c++) {
        const a = CORNERS[c][0] - 0.5;
        const bb = CORNERS[c][1] - 0.5;
        const lx = (f.n[0] * 0.5 + a * f.u[0] + bb * f.v[0]) * bx.s[0];
        const ly = (f.n[1] * 0.5 + a * f.u[1] + bb * f.v[1]) * bx.s[1];
        const lz = (f.n[2] * 0.5 + a * f.u[2] + bb * f.v[2]) * bx.s[2];
        const q = xf(lx, ly, lz);
        pos.push(bx.p[0] + q[0], bx.p[1] + q[1], bx.p[2] + q[2]);
        nor.push(n[0], n[1], n[2]);
        col.push(r, g, b);
        if (extras) sway.push(extras[bi][0], extras[bi][1]);
      }
      idx.push(vc, vc + 1, vc + 2, vc, vc + 2, vc + 3);
      vc += 4;
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  if (extras) geo.setAttribute('aSway', new THREE.BufferAttribute(new Float32Array(sway), 2));
  geo.setIndex(vc > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
  geo.computeBoundingSphere();
  return geo;
}

/** Unit-cube vertex template for GPU-animated cube clouds (smoke): position, normal and a per-cube attribute. */
export function cubeCloudGeometry(count: number, perCube: (n: number) => [number, number, number, number]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const rnd: number[] = [];
  const idx: number[] = [];
  let vc = 0;
  for (let n = 0; n < count; n++) {
    const a4 = perCube(n);
    for (const f of FACES) {
      for (let c = 0; c < 4; c++) {
        const a = CORNERS[c][0] - 0.5;
        const bb = CORNERS[c][1] - 0.5;
        pos.push(f.n[0] * 0.5 + a * f.u[0] + bb * f.v[0], f.n[1] * 0.5 + a * f.u[1] + bb * f.v[1], f.n[2] * 0.5 + a * f.u[2] + bb * f.v[2]);
        nor.push(f.n[0], f.n[1], f.n[2]);
        rnd.push(a4[0], a4[1], a4[2], a4[3]);
      }
      idx.push(vc, vc + 1, vc + 2, vc, vc + 2, vc + 3);
      vc += 4;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(new Float32Array(rnd), 4));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
  return geo;
}
