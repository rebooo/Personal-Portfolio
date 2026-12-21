import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LANDING_Y, bridgeLinks, chunkOrigin, getChunk, landingLocal } from '../../data/loadChunks';
import { hash01 } from '../../data/hash';
import { chunkOffsets, motionScale, sceneTime, smoothstep01 } from './motion';

export const OVERLAP = 0.16; // planks reach this far onto each landing
const WIDTH = 0.96; // the landing is 2 columns = 1.0 wide
const HALF_W = 0.46;
const PLANK_T = 0.07;
const PLANK_STEP = 0.27;
const SAG = 0.12;
const POST_H = 0.5;
const ROPE_RISE = 0.43;
const ROPE_SEGS = 6;
const POSTS = 4;
const RAILS = POSTS + 2 * ROPE_SEGS;
const FLAGS = [0xf65748, 0xffb832, 0xfff2c1, 0x26b9bb, 0xf65748];
const PER_BRIDGE_RAILS = RAILS + 2 * FLAGS.length;
const STONE_PARTS = 3; // body, grass / stone cap, tapered tip
const GRASS = 0x5f8f3a;
const STONE = [0x7d7f86, 0x6f7272, 0x8a8d94];
const TIP = 0x5a4c42;

export interface Link {
  /** Position in `bridgeLinks`. */
  index: number;
  a: string;
  b: string;
  style: 'bridge' | 'stones';
  seed: number;
  /** Deck-end points (world, at rest, without the live chunk offsets) and outward directions. */
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  nax: number;
  naz: number;
  nbx: number;
  nbz: number;
  planks: number;
  stones: number;
  stoneData: Stone[];
  /** First instance index of this link in the plank / rail / stone meshes. */
  pFirst: number;
  rFirst: number;
  sFirst: number;
  phase: number;
}

/** Deck height at fraction f of the span: linear between the ends, minus a parabolic catenary sag. */
const deckY = (y0: number, y1: number, sag: number, f: number) => y0 + (y1 - y0) * f - sag * 4 * f * (1 - f);
const deckSlope = (y0: number, y1: number, sag: number, planar: number, f: number) => Math.atan2(y1 - y0 - sag * 4 * (1 - 2 * f), planar);

/** Fixed, seeded look of one stepping stone (computed once, never per frame). */
interface Stone {
  size: number;
  lateral: number;
  bobW: number;
  yaw: number;
  grass: boolean;
}

function buildLinks() {
  let p = 0;
  let r = 0;
  let s = 0;
  const out: Link[] = [];
  bridgeLinks.forEach((l, n) => {
    const ca = getChunk(l.a);
    const cb = getChunk(l.b);
    if (!ca || !cb) return;
    const oa = chunkOrigin(ca);
    const ob = chunkOrigin(cb);
    const la = landingLocal(l.aSide, l.aCol);
    const lb = landingLocal(l.bSide, l.bCol);
    const ax = oa[0] + la.x;
    const az = oa[2] + la.z;
    const bx = ob[0] + lb.x;
    const bz = ob[2] + lb.z;
    const planar = Math.hypot(bx - ax, bz - az);
    const nStones = l.style === 'stones' ? Math.min(6, Math.max(4, Math.round(planar / 0.42))) : 0;
    const link: Link = {
      index: n,
        a: l.a,
      b: l.b,
      style: l.style,
      seed: l.seed,
      ax,
      ay: oa[1] + LANDING_Y,
      az,
      bx,
      by: ob[1] + LANDING_Y,
      bz,
      nax: la.nx,
      naz: la.nz,
      nbx: lb.nx,
      nbz: lb.nz,
      planks: l.style === 'bridge' ? Math.max(6, Math.ceil((planar + OVERLAP * 2) / PLANK_STEP)) : 0,
      stones: nStones,
      stoneData: Array.from({ length: nStones }, (_, k) => ({
        size: 0.36 + 0.12 * hash01(`${l.seed}|s${k}`),
        lateral: (k % 2 ? 1 : -1) * (0.1 + 0.1 * hash01(`${l.seed}|l${k}`)),
        bobW: 0.8 + 0.5 * hash01(`${l.seed}|b${k}`),
        yaw: hash01(`${l.seed}|y${k}`) * 1.6,
        grass: hash01(`${l.seed}|g${k}`) < 0.65,
      })),
      pFirst: p,
      rFirst: r,
      sFirst: s,
      phase: n * 1.7 + l.seed * 3,
    };
    p += link.planks;
    if (l.style === 'bridge') r += PER_BRIDGE_RAILS;
    s += link.stones * STONE_PARTS;
    out.push(link);
  });
  return { links: out, nPlanks: p, nRails: r, nStones: s };
}


let built: ReturnType<typeof buildLinks> | null = null;
const links3 = () => (built ??= buildLinks());
/** Every link, for whoever has to walk them. */
export const allLinks = (): Link[] => links3().links;

const sagOf = (l: Link) => SAG + 0.03 * motionScale.current * Math.sin(sceneTime.current * 1.3 + l.phase);

/** Walking surface of a rope bridge at fraction `f` from island a to island b, moving with both islands. */
export function deckPoint(l: Link, f: number, out: THREE.Vector3) {
  const x0 = l.ax - l.nax * OVERLAP;
  const z0 = l.az - l.naz * OVERLAP;
  const x1 = l.bx - l.nbx * OVERLAP;
  const z1 = l.bz - l.nbz * OVERLAP;
  const y0 = l.ay + (chunkOffsets.get(l.a)?.y ?? 0);
  const y1 = l.by + (chunkOffsets.get(l.b)?.y ?? 0);
  return out.set(x0 + (x1 - x0) * f, deckY(y0, y1, sagOf(l), f) + PLANK_T / 2, z0 + (z1 - z0) * f);
}

/** Top of stepping stone `k`; −1 and `stones` are the landings at either end. */
export function stonePoint(l: Link, k: number, out: THREE.Vector3) {
  if (k < 0 || k >= l.stones) return deckPoint(l, k < 0 ? 0 : 1, out);
  const st = l.stoneData[k];
  const f = (k + 0.5) / l.stones;
  const y0 = l.ay + (chunkOffsets.get(l.a)?.y ?? 0);
  const y1 = l.by + (chunkOffsets.get(l.b)?.y ?? 0);
  const dx = l.bx - l.ax;
  const dz = l.bz - l.az;
  const planar = Math.hypot(dx, dz);
  const bob = 0.05 * motionScale.current * Math.sin(sceneTime.current * st.bobW + k * 1.9 + l.phase);
  const y = y0 + (y1 - y0) * smoothstep01(f) + Math.sin(Math.PI * f) * 0.16 + bob;
  return out.set(l.ax + dx * f - (dz / planar) * st.lateral, y, l.az + dz * f + (dx / planar) * st.lateral);
}

/**
 * Links between neighbouring chunks, derived from the data (≤ 3 instanced meshes for ALL of them):
 *  - 'bridge': rope-and-plank bridge. Planks follow the 3D segment between the two landings (angled in plan, sloping in
 *    height) with a catenary sag, rope posts at both ends and rope rails.
 *  - 'stones': 4–6 floating stepping stones arcing between the landings (big height difference, or chosen by the pair
 *    hash); each with its own gentle bob.
 * Both end on their chunk's live offset (`chunkOffsets`: rise + bob + hover lift), so links flex with the islands.
 */
export function Bridges() {
  const planks = useRef<THREE.InstancedMesh>(null);
  const rails = useRef<THREE.InstancedMesh>(null);
  const stones = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const { links, nPlanks, nRails, nStones } = links3();

  const place = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, pitch: number, sx: number, sy: number, sz: number) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(-pitch, yaw, 0, 'YXZ');
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  };
  const hide = (mesh: THREE.InstancedMesh, from: number, count: number) => {
    dummy.scale.setScalar(0);
    dummy.position.set(0, -50, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    for (let i = 0; i < count; i++) mesh.setMatrixAt(from + i, dummy.matrix);
  };

  const update = () => {
    const pm = planks.current;
    const rm = rails.current;
    const sm = stones.current;
    const ms = motionScale.current;
    const t = sceneTime.current;
    for (let n = 0; n < links.length; n++) {
      const l = links[n];
      const oa = chunkOffsets.get(l.a);
      const ob = chunkOffsets.get(l.b);
      const ready = !!oa && !!ob && oa.ready && ob.ready;
      if (l.style === 'bridge' && pm && rm) {
        if (!ready) {
          hide(pm, l.pFirst, l.planks);
          hide(rm, l.rFirst, PER_BRIDGE_RAILS);
          continue;
        }
        // Deck ends reach OVERLAP onto each landing (inwards = −outward).
        const x0 = l.ax - l.nax * OVERLAP;
        const z0 = l.az - l.naz * OVERLAP;
        const x1 = l.bx - l.nbx * OVERLAP;
        const z1 = l.bz - l.nbz * OVERLAP;
        const y0 = l.ay + oa.y;
        const y1 = l.by + ob.y;
        const dx = x1 - x0;
        const dz = z1 - z0;
        const planar = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx, dz);
        const sag = sagOf(l);
        const px = -dz / planar; // horizontal perpendicular
        const pz = dx / planar;
        const len3 = Math.hypot(planar, y1 - y0);
        for (let q = 0; q < l.planks; q++) {
          const f = (q + 0.5) / l.planks;
          place(pm, l.pFirst + q, x0 + dx * f, deckY(y0, y1, sag, f), z0 + dz * f, yaw, deckSlope(y0, y1, sag, planar, f), WIDTH, PLANK_T, (len3 / l.planks) * 0.9);
        }
        let r = l.rFirst;
        const fp0 = 0.07;
        const fp1 = 0.93;
        for (let end = 0; end < 2; end++) {
          const f = end === 0 ? fp0 : fp1;
          for (let sd = 0; sd < 2; sd++) {
            const side = sd * 2 - 1;
            place(rm, r++, x0 + dx * f + px * side * HALF_W, deckY(y0, y1, sag, f) + POST_H / 2 - 0.02, z0 + dz * f + pz * side * HALF_W, 0, 0, 0.09, POST_H, 0.09);
          }
        }
        for (let sd = 0; sd < 2; sd++) {
          const side = sd * 2 - 1;
          for (let s = 0; s < ROPE_SEGS; s++) {
            const fa = fp0 + ((fp1 - fp0) * s) / ROPE_SEGS;
            const fb = fp0 + ((fp1 - fp0) * (s + 1)) / ROPE_SEGS;
            const ya = deckY(y0, y1, sag, fa) + ROPE_RISE;
            const yb = deckY(y0, y1, sag, fb) + ROPE_RISE;
            const xa = x0 + dx * fa + px * side * HALF_W;
            const za = z0 + dz * fa + pz * side * HALF_W;
            const xb = x0 + dx * fb + px * side * HALF_W;
            const zb = z0 + dz * fb + pz * side * HALF_W;
            const run = Math.hypot(xb - xa, zb - za);
            place(rm, r++, (xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2, yaw, Math.atan2(yb - ya, run), 0.04, 0.04, Math.hypot(run, yb - ya) + 0.015);
          }
        }
        // Two stepped folds per pennant, on one rope only. Reuse the existing instanced rail mesh.
        for (let q = 0; q < FLAGS.length; q++) {
          const f = fp0 + (fp1 - fp0) * (q + 1) / (FLAGS.length + 1);
          const x = x0 + dx * f + px * HALF_W;
          const z = z0 + dz * f + pz * HALF_W;
          const y = deckY(y0, y1, sag, f) + ROPE_RISE;
          const wave = ms * 0.045 * Math.sin(2.8 * t - q * 0.75 + l.phase);
          place(rm, r++, x, y - 0.11, z, yaw, 0, 0.05, 0.22, 0.28);
          place(rm, r++, x + px * wave, y - 0.27, z + pz * wave, yaw, 0, 0.055, 0.11, 0.14);
        }
      } else if (l.style === 'stones' && sm) {
        if (!ready) {
          hide(sm, l.sFirst, l.stones * STONE_PARTS);
          continue;
        }
        const x0 = l.ax;
        const z0 = l.az;
        const dx = l.bx - l.ax;
        const dz = l.bz - l.az;
        const planar = Math.hypot(dx, dz);
        const px = -dz / planar;
        const pz = dx / planar;
        const y0 = l.ay + oa.y;
        const y1 = l.by + ob.y;
        for (let k = 0; k < l.stones; k++) {
          const st = l.stoneData[k];
          const f = (k + 0.5) / l.stones;
          const bob = 0.05 * ms * Math.sin(t * st.bobW + k * 1.9 + l.phase);
          // Climb in a smooth S between the two landings, plus a small arc; the top surface is the walking height.
          const top = y0 + (y1 - y0) * smoothstep01(f) + Math.sin(Math.PI * f) * 0.16 + bob;
          const x = x0 + dx * f + px * st.lateral;
          const z = z0 + dz * f + pz * st.lateral;
          const i = l.sFirst + k * STONE_PARTS;
          // Body and cap are stacked, never overlapping: any shared or near-shared face z-fights at this camera's depth
          // range (the cap's top used to be coplanar with the body's, and its sides only 0.008 outside the body's).
          place(sm, i, x, top - 0.195, z, st.yaw, 0, st.size, 0.25, st.size);
          place(sm, i + 1, x, top - 0.035, z, st.yaw, 0, st.size * 1.04, 0.07, st.size * 1.04);
          place(sm, i + 2, x, top - 0.36, z, st.yaw + 0.4, 0, st.size * 0.62, 0.22, st.size * 0.62);
        }
      }
    }
    if (pm) pm.instanceMatrix.needsUpdate = true;
    if (rm) rm.instanceMatrix.needsUpdate = true;
    if (sm) sm.instanceMatrix.needsUpdate = true;
  };

  useLayoutEffect(() => {
    const c = new THREE.Color();
    const pm = planks.current;
    const rm = rails.current;
    const sm = stones.current;
    if (pm) {
      for (let i = 0; i < nPlanks; i++) pm.setColorAt(i, c.setHex(i % 2 ? 0x985f3b : 0xb5804c));
      if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
    }
    if (rm) {
      for (const l of links) {
        if (l.style !== 'bridge') continue;
        for (let q = 0; q < PER_BRIDGE_RAILS; q++) rm.setColorAt(l.rFirst + q, c.setHex(q >= RAILS ? FLAGS[Math.floor((q - RAILS) / 2)] : q < POSTS ? 0x3b2a1b : 0x5a4430));
      }
      if (rm.instanceColor) rm.instanceColor.needsUpdate = true;
    }
    if (sm) {
      for (const l of links) {
        if (l.style !== 'stones') continue;
        for (let k = 0; k < l.stones; k++) {
          const i = l.sFirst + k * STONE_PARTS;
          sm.setColorAt(i, c.setHex(STONE[k % 3]));
          sm.setColorAt(i + 1, c.setHex(l.stoneData[k].grass ? GRASS : STONE[(k + 1) % 3]));
          sm.setColorAt(i + 2, c.setHex(TIP));
        }
      }
      if (sm.instanceColor) sm.instanceColor.needsUpdate = true;
    }
    update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links]);

  // Bridge motion is sub-pixel on most frames. Refresh the transforms at most 30 times per second.
  const lastUpdate = useRef(-Infinity);
  useFrame(({ clock }) => {
    if (clock.elapsedTime - lastUpdate.current < 1 / 30 - 0.001) return;
    lastUpdate.current = clock.elapsedTime;
    update();
  });

  if (links.length === 0) return null;
  return (
    <>
      {nPlanks > 0 && (
        <instancedMesh ref={planks} args={[undefined, undefined, nPlanks]} castShadow receiveShadow frustumCulled={false} raycast={() => null}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial roughness={0.95} flatShading />
        </instancedMesh>
      )}
      {nRails > 0 && (
        <instancedMesh ref={rails} args={[undefined, undefined, nRails]} frustumCulled={false} raycast={() => null}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial roughness={1} flatShading />
        </instancedMesh>
      )}
      {nStones > 0 && (
        <instancedMesh ref={stones} args={[undefined, undefined, nStones]} castShadow receiveShadow frustumCulled={false} raycast={() => null}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial roughness={0.95} flatShading />
        </instancedMesh>
      )}
    </>
  );
}
