import { useMemo } from 'react';
import type { Chunk } from '../../types/chunk';
import { generateChunk } from './biomes';
import { LavaEmbers } from './LavaEmbers';
import { GlowMesh, VoxelMesh } from './VoxelMeshes';
import { PROPS } from './props';
import { BeaconBeam } from './props/BeaconBeam';

/** Procedural visual for a chunk: voxel terrain, prop, optional beacon beam, rising lava embers. */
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
      {data.lavaSurface.length > 0 && <LavaEmbers sources={data.lavaSurface} seed={chunk.id} />}
    </group>
  );
}
