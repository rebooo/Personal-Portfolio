import { useEffect, useMemo, type RefObject } from 'react';
import * as THREE from 'three';
import { PieceMesh } from '../FigureBatches';
import { boxesGeometry } from '../mesher';
import type { DecorBox, Vec3 } from '../voxel';

/** Everyone who lives here shares one matte, vertex-coloured material. */
export const folkMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

/** Unlit details (lanterns, eyes, buttons), always as bright as they were painted. */
export const litMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

export const b = (p: Vec3, s: Vec3 | number, c: number, rotZ = 0, rotX = 0, rotY = 0): DecorBox => ({
  p,
  s: typeof s === 'number' ? [s, s, s] : s,
  c,
  rotX,
  rotY,
  rotZ,
});

/** Merge named parts into geometries that live as long as the component. */
export function useParts<K extends string>(build: () => Record<K, DecorBox[]>): Record<K, THREE.BufferGeometry> {
  const parts = useMemo(
    () => Object.fromEntries(Object.entries<DecorBox[]>(build()).map(([k, v]) => [k, boxesGeometry(v)!])) as Record<K, THREE.BufferGeometry>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => () => Object.values<THREE.BufferGeometry>(parts).forEach((g) => g.dispose()), [parts]);
  return parts;
}

export function Part({ geometry, shadow = true }: { geometry: THREE.BufferGeometry; shadow?: boolean }) {
  return <PieceMesh geometry={geometry} material={folkMaterial} shadow={shadow} />;
}

export interface Outfit {
  skin: number;
  hair: number;
  top: number;
  trim: number;
  legs: number;
  shoes: number;
  /** Extra boxes, authored around the part's own pivot. */
  onHead?: DecorBox[];
  onTorso?: DecorBox[];
  onHand?: DecorBox[];
}

/** A person two thirds of a unit tall, in the same proportions as the owner's own character. */
export const personParts = (o: Outfit) => ({
  leg: [b([0, -0.09, 0], [0.085, 0.18, 0.1], o.legs), b([0, -0.2, 0.01], [0.09, 0.04, 0.12], o.shoes)],
  arm: [b([0, -0.08, 0], [0.07, 0.16, 0.08], o.top), b([0, -0.185, 0], [0.065, 0.05, 0.075], o.skin)],
  hand: [b([0, -0.08, 0], [0.07, 0.16, 0.08], o.top), b([0, -0.185, 0], [0.065, 0.05, 0.075], o.skin), ...(o.onHand ?? [])],
  torso: [b([0, 0.33, 0], [0.2, 0.22, 0.12], o.top), b([0, 0.235, 0], [0.205, 0.03, 0.125], o.trim), ...(o.onTorso ?? [])],
  head: [
    b([0, 0.1, 0], [0.2, 0.2, 0.2], o.skin),
    b([0, 0.185, -0.005], [0.212, 0.05, 0.212], o.hair),
    b([0, 0.12, -0.085], [0.212, 0.14, 0.045], o.hair),
    b([0.098, 0.15, -0.02], [0.018, 0.08, 0.17], o.hair),
    b([-0.098, 0.15, -0.02], [0.018, 0.08, 0.17], o.hair),
    b([0.045, 0.095, 0.101], [0.032, 0.04, 0.004], 0x1b1b1f),
    b([-0.045, 0.095, 0.101], [0.032, 0.04, 0.004], 0x1b1b1f),
    ...(o.onHead ?? []),
  ],
});

export interface Rig {
  body: THREE.Group | null;
  head: THREE.Group | null;
  armL: THREE.Group | null;
  armR: THREE.Group | null;
  legL: THREE.Group | null;
  legR: THREE.Group | null;
}
export const emptyRig = (): Rig => ({ body: null, head: null, armL: null, armR: null, legL: null, legR: null });

export function Person({ rig, parts }: { rig: RefObject<Rig>; parts: Record<'leg' | 'arm' | 'hand' | 'torso' | 'head', THREE.BufferGeometry> }) {
  const at = (k: keyof Rig) => (g: THREE.Group | null) => {
    rig.current[k] = g;
  };
  return (
    <group ref={at('body')}>
      <group ref={at('legL')} position={[0.05, 0.22, 0]}><Part geometry={parts.leg} /></group>
      <group ref={at('legR')} position={[-0.05, 0.22, 0]}><Part geometry={parts.leg} /></group>
      <Part geometry={parts.torso} />
      <group ref={at('armL')} position={[0.137, 0.43, 0]}><Part geometry={parts.arm} /></group>
      <group ref={at('armR')} position={[-0.137, 0.43, 0]}><Part geometry={parts.hand} /></group>
      <group ref={at('head')} position={[0, 0.445, 0]}><Part geometry={parts.head} /></group>
    </group>
  );
}

/** Damp an angle the short way round. */
export const turnTo = (a: number, goal: number, lambda: number, dt: number) =>
  a + Math.atan2(Math.sin(goal - a), Math.cos(goal - a)) * (1 - Math.exp(-lambda * dt));
