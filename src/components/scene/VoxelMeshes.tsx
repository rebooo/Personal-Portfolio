import { useLayoutEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { VOXEL } from '../../data/loadChunks';
import { nightFactor } from '../../state/useWorldStore';
import type { GenVoxel } from './voxel';

function fillInstances(mesh: THREE.InstancedMesh, voxels: GenVoxel[]) {
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  voxels.forEach((v, i) => {
    dummy.position.set(v.x, v.y, v.z);
    dummy.scale.setScalar(v.s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(v.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** All lit (non-emissive) voxels of a chunk in ONE draw call. */
export function VoxelMesh({ voxels }: { voxels: GenVoxel[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (ref.current) fillInstances(ref.current, voxels);
  }, [voxels]);
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, voxels.length]}
      castShadow
      receiveShadow
      frustumCulled={false}
    >
      <boxGeometry args={[VOXEL, VOXEL, VOXEL]} />
      <meshStandardMaterial flatShading roughness={0.95} metalness={0} />
    </instancedMesh>
  );
}

/**
 * Emissive voxels (lava, flame, beacon tip). Unlit so the authored colours stay vivid;
 * brightness is a colour multiplier that rises with the night factor (lava keeps a
 * baseline glow by day).
 */
export function GlowMesh({ voxels }: { voxels: GenVoxel[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useLayoutEffect(() => {
    if (ref.current) fillInstances(ref.current, voxels);
  }, [voxels]);
  useFrame(() => {
    mat.current?.color.setScalar(0.92 + 0.5 * nightFactor.current);
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, voxels.length]} frustumCulled={false}>
      <boxGeometry args={[VOXEL, VOXEL, VOXEL]} />
      <meshBasicMaterial ref={mat} toneMapped={false} />
    </instancedMesh>
  );
}
