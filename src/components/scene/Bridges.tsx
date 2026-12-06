import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CHUNK_SIZE, LANDING_Y, bridgeLinks, getChunk, gridToWorld } from '../../data/loadChunks';
import { chunkOffsets, motionScale, sceneTime } from './motion';

const PLANKS = 6;
const ROPE_SEGS = 6;
const POSTS = 4;
const OVERLAP = 0.18; // planks reach this far onto each landing
const WIDTH = 0.96; // the landing is 2 columns = 1.0 wide
const HALF_W = 0.46;
const PLANK_T = 0.07;
const SAG = 0.09;
const POST_H = 0.5;
const ROPE_RISE = 0.43;
const PER_LINK_FIXED = POSTS + 2 * ROPE_SEGS;

interface Link {
  a: string;
  b: string;
  axis: 'x' | 'z';
  /** Fixed world coordinate across the span. */
  cross: number;
  /** World coordinate along the span where A's / B's landing edge is. */
  edgeA: number;
  edgeB: number;
  phase: number;
}

/** Deck height at fraction f of the span (linear between the endpoints, minus a parabolic catenary sag). */
const deckY = (yA: number, yB: number, sag: number, f: number) => yA + (yB - yA) * f - sag * 4 * f * (1 - f);
const deckSlope = (yA: number, yB: number, sag: number, len: number, f: number) =>
  Math.atan((yB - yA - sag * 4 * (1 - 2 * f)) / len);

const PLANK_COLORS = [0x8a6a42, 0x6b4f30];
const POST_COLOR = 0x3b2a1b;
const ROPE_COLOR = 0x5a4430;

/**
 * Rope-and-plank bridges across every gap between orthogonally adjacent chunks (derived from the data). ALL bridges
 * share two instanced meshes (planks, and posts + rope segments). Each frame every plank is re-placed between the
 * two endpoint chunk offsets (`chunkOffsets`: rise + bob + hover lift) with a small catenary sag, so the bridges flex
 * as the islands bob out of phase. Not raycastable.
 */
export function Bridges() {
  const planks = useRef<THREE.InstancedMesh>(null);
  const rails = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const links = useMemo<Link[]>(
    () =>
      bridgeLinks.flatMap((l, n) => {
        const ca = getChunk(l.a);
        const cb = getChunk(l.b);
        if (!ca || !cb) return [];
        const [ax, , az] = gridToWorld(ca.grid);
        const [bx, , bz] = gridToWorld(cb.grid);
        const half = CHUNK_SIZE / 2;
        return [
          l.axis === 'x'
            ? { ...l, cross: az, edgeA: ax + half, edgeB: bx - half, phase: n * 1.7 }
            : { ...l, cross: ax, edgeA: az + half, edgeB: bz - half, phase: n * 1.7 },
        ];
      }),
    [],
  );

  const place = (mesh: THREE.InstancedMesh, index: number, l: Link, u: number, y: number, across: number, len: number, thick: number, w: number, slope: number) => {
    if (l.axis === 'x') {
      dummy.position.set(u, y, l.cross + across);
      dummy.rotation.set(0, 0, slope);
      dummy.scale.set(len, thick, w);
    } else {
      dummy.position.set(l.cross + across, y, u);
      dummy.rotation.set(-slope, 0, 0);
      dummy.scale.set(w, thick, len);
    }
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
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
    if (!pm || !rm) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    for (let n = 0; n < links.length; n++) {
      const l = links[n];
      const oa = chunkOffsets.get(l.a);
      const ob = chunkOffsets.get(l.b);
      const pBase = n * PLANKS;
      const rBase = n * PER_LINK_FIXED;
      if (!oa || !ob || !oa.ready || !ob.ready) {
        hide(pm, pBase, PLANKS);
        hide(rm, rBase, PER_LINK_FIXED);
        continue;
      }
      const u0 = l.edgeA - OVERLAP;
      const u1 = l.edgeB + OVERLAP;
      const len = u1 - u0;
      const yA = LANDING_Y + oa.y;
      const yB = LANDING_Y + ob.y;
      const sag = SAG + 0.03 * ms * Math.sin(t * 1.3 + l.phase);

      for (let p = 0; p < PLANKS; p++) {
        const f = (p + 0.5) / PLANKS;
        place(pm, pBase + p, l, u0 + len * f, deckY(yA, yB, sag, f), 0, (len / PLANKS) * 0.9, PLANK_T, WIDTH, deckSlope(yA, yB, sag, len, f));
      }

      // Posts at the four corners of the deck ends (each rides its own chunk), rope rails between their tops.
      let r = rBase;
      const postU0 = u0 + 0.1;
      const postU1 = u1 - 0.1;
      for (let sd = 0; sd < 2; sd++) {
        place(rm, r++, l, postU0, yA + POST_H / 2 - 0.02, (sd * 2 - 1) * HALF_W, 0.09, POST_H, 0.09, 0);
      }
      for (let sd = 0; sd < 2; sd++) {
        place(rm, r++, l, postU1, yB + POST_H / 2 - 0.02, (sd * 2 - 1) * HALF_W, 0.09, POST_H, 0.09, 0);
      }
      const fp0 = (postU0 - u0) / len;
      const fp1 = (postU1 - u0) / len;
      for (let sd = 0; sd < 2; sd++) {
        const side = sd * 2 - 1;
        for (let s = 0; s < ROPE_SEGS; s++) {
          const fa = fp0 + ((fp1 - fp0) * s) / ROPE_SEGS;
          const fb = fp0 + ((fp1 - fp0) * (s + 1)) / ROPE_SEGS;
          const ya = deckY(yA, yB, sag, fa) + ROPE_RISE;
          const yb = deckY(yA, yB, sag, fb) + ROPE_RISE;
          const ua = u0 + len * fa;
          const ub = u0 + len * fb;
          const seg = Math.hypot(ub - ua, yb - ya);
          place(rm, r++, l, (ua + ub) / 2, (ya + yb) / 2, side * HALF_W, seg + 0.015, 0.04, 0.04, Math.atan2(yb - ya, ub - ua));
        }
      }
    }
    pm.instanceMatrix.needsUpdate = true;
    rm.instanceMatrix.needsUpdate = true;
  };

  useLayoutEffect(() => {
    const pm = planks.current;
    const rm = rails.current;
    if (!pm || !rm) return;
    const c = new THREE.Color();
    for (let i = 0; i < links.length * PLANKS; i++) pm.setColorAt(i, c.setHex(PLANK_COLORS[i % 2]));
    for (let i = 0; i < links.length * PER_LINK_FIXED; i++) {
      const isPost = i % PER_LINK_FIXED < POSTS;
      rm.setColorAt(i, c.setHex(isPost ? POST_COLOR : ROPE_COLOR));
    }
    if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
    if (rm.instanceColor) rm.instanceColor.needsUpdate = true;
    update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links]);

  useFrame(update);

  if (links.length === 0) return null;
  return (
    <>
      <instancedMesh
        ref={planks}
        args={[undefined, undefined, links.length * PLANKS]}
        castShadow
        receiveShadow
        frustumCulled={false}
        raycast={() => null}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.95} flatShading />
      </instancedMesh>
      <instancedMesh
        ref={rails}
        args={[undefined, undefined, links.length * PER_LINK_FIXED]}
        frustumCulled={false}
        raycast={() => null}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={1} flatShading />
      </instancedMesh>
    </>
  );
}
