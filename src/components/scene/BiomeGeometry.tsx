import { useMemo } from 'react';
import type { Chunk } from '../../types/chunk';
import { generateChunk } from './biomes';
import { Features } from './features';
import { Flora } from './features/Weatherwork';
import { Resident } from './features/Resident';
import { LavaEmbers } from './LavaEmbers';
import { boxesGeometry, meshGrid } from './mesher';
import { DecorMesh, GlowDecorMesh, GlowMesh, SolidMesh, WaterMesh, useDisposeGeometries } from './VoxelMeshes';
import { Vines, vinesGeometry } from './Vines';

/**
 * Procedural visual for a chunk. The grid is meshed once (face-culled) into ONE opaque, ONE emissive and ONE water
 * geometry; small decorations are merged into ONE more; vines are ONE; animated details are typed `features`.
 */
export function BiomeGeometry({ chunk }: { chunk: Chunk }) {
  const data = useMemo(() => generateChunk(chunk), [chunk]);
  const meshed = useMemo(() => meshGrid(data.grid), [data]);
  const decor = useMemo(() => boxesGeometry(data.decor), [data]);
  const glowDecor = useMemo(() => boxesGeometry(data.glowDecor), [data]);
  const vines = useMemo(() => vinesGeometry(data.vines), [data]);
  const flora = useMemo(() => boxesGeometry(data.flora, data.floraSway), [data]);
  useDisposeGeometries([flora, meshed.solid, meshed.glow, meshed.water, decor, glowDecor, vines]);

  return (
    <group>
      {meshed.solid && <SolidMesh geometry={meshed.solid} />}
      {decor && <DecorMesh geometry={decor} />}
      {glowDecor && <GlowDecorMesh geometry={glowDecor} />}
      {meshed.glow && <GlowMesh geometry={meshed.glow} />}
      {meshed.water && <WaterMesh geometry={meshed.water} />}
      {vines && <Vines geometry={vines} />}
      {flora && <Flora geometry={flora} />}
      <Features features={data.features} seed={chunk.id} />
      {data.lavaSurface.length > 0 && <LavaEmbers sources={data.lavaSurface} seed={chunk.id} />}
      {chunk.avatar && <Resident data={data} seed={chunk.id} />}
    </group>
  );
}
