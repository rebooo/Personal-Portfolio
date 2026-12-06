import { useMemo } from 'react';
import * as THREE from 'three';

const geo = new THREE.BoxGeometry(1, 1, 1);
const litCache = new Map<string, THREE.MeshStandardMaterial>();

function litMaterial(color: string, metal = 0, rough = 0.9, emissive?: string) {
  const key = `${color}|${metal}|${rough}|${emissive ?? ''}`;
  let m = litCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      flatShading: true,
      metalness: metal,
      roughness: rough,
      emissive: emissive ?? '#000000',
      emissiveIntensity: emissive ? 0.6 : 0,
    });
    litCache.set(key, m);
  }
  return m;
}

type V3 = [number, number, number];

interface BlockProps {
  /** Centre position (prop-local, ground = y 0). */
  p: V3;
  /** Size in world units. */
  s: V3 | number;
  c: string;
  metal?: number;
  rough?: number;
  emissive?: string;
  rotY?: number;
}

/** A small lit cube/box used to compose props. */
export function Block({ p, s, c, metal, rough, emissive, rotY }: BlockProps) {
  const scale = useMemo<V3>(() => (typeof s === 'number' ? [s, s, s] : s), [s]);
  return (
    <mesh
      geometry={geo}
      material={litMaterial(c, metal, rough, emissive)}
      position={p}
      scale={scale}
      rotation={[0, rotY ?? 0, 0]}
      castShadow
      receiveShadow
    />
  );
}
