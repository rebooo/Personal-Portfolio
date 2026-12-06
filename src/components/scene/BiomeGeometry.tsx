import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Chunk } from '../../types/chunk';
import { nightFactor } from '../../state/useWorldStore';
import { generateChunk } from './biomes';
import { GlowMesh, VoxelMesh } from './VoxelMeshes';
import { PROPS } from './props';
import type { Vec3 } from './voxel';

/** Thin additive light beam that fades in at night. */
function BeaconBeam({ position }: { position: Vec3 }) {
  const inner = useRef<THREE.MeshBasicMaterial>(null);
  const outer = useRef<THREE.MeshBasicMaterial>(null);
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const n = nightFactor.current;
    if (group.current) group.current.visible = n > 0.01;
    if (inner.current) inner.current.opacity = 0.75 * n;
    if (outer.current) outer.current.opacity = 0.22 * n;
  });
  const H = 16;
  return (
    <group ref={group} position={[position[0], position[1] + H / 2, position[2]]} visible={false}>
      <mesh>
        <cylinderGeometry args={[0.07, 0.07, H, 8, 1, true]} />
        <meshBasicMaterial
          ref={inner}
          color="#c8f6ff"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh>
        <cylinderGeometry args={[0.2, 0.2, H, 12, 1, true]} />
        <meshBasicMaterial
          ref={outer}
          color="#7fe3ff"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}


/** Procedural visual for a chunk: voxel terrain, prop, optional beacon beam. */
export function BiomeGeometry({ chunk }: { chunk: Chunk }) {
  const data = useMemo(() => generateChunk(chunk), [chunk]);
  const Prop = chunk.prop ? PROPS[chunk.prop] : undefined;
  return (
    <group>
      <VoxelMesh key={`s-${chunk.id}`} voxels={data.solid} />
      {data.glow.length > 0 && <GlowMesh key={`g-${chunk.id}`} voxels={data.glow} />}
      {Prop && (
        <group position={data.anchor}>
          <Prop />
        </group>
      )}
      {data.beam && <BeaconBeam position={data.beam} />}
    </group>
  );
}
