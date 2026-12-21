import { useMemo } from 'react';
import type { Chunk } from '../../types/chunk';
import { generateChunk } from './biomes';
import { Features } from './features';
import { Flora } from './features/Weatherwork';
import { Resident } from './features/Resident';
import { LavaEmbers } from './LavaEmbers';
import { boxesGeometry, meshGrid } from './mesher';
import { DecorMesh, GlowDecorMesh, GlowMesh, SolidMesh, WaterMesh, useDisposeGeometries } from './VoxelMeshes';
import { useCeiling, useQuality } from './quality';
import { Vines, vineBoxes, vinesGeometry } from './Vines';

/**
 * Procedural visual for a chunk. The grid is meshed once (face-culled) into ONE opaque, ONE emissive and ONE water
 * geometry. Low-end starts fold decorations, vines and grass into the opaque mesh. Features animate separately.
 */
export function BiomeGeometry({ chunk }: { chunk: Chunk }) {
  const level = useQuality();
  // Choose topology once. Runtime quality changes must not re-mesh the whole world.
  const ceiling = useCeiling();
  const compact = ceiling < 2;
  const data = useMemo(() => generateChunk(chunk), [chunk]);
  const meshed = useMemo(() => {
    const boxes = compact ? [...data.decor, ...data.flora, ...vineBoxes(data.vines).boxes] : undefined;
    return meshGrid(data.grid, ceiling >= 3, boxes);
  }, [data, ceiling, compact]);
  const decor = useMemo(() => compact ? null : boxesGeometry(data.decor), [data, compact]);
  const glowDecor = useMemo(() => boxesGeometry(data.glowDecor), [data]);
  const vines = useMemo(() => compact ? null : vinesGeometry(data.vines), [data, compact]);
  const flora = useMemo(() => compact ? null : boxesGeometry(data.flora, data.floraSway), [data, compact]);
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
      {level >= 2 && data.lavaSurface.length > 0 && <LavaEmbers sources={data.lavaSurface} seed={chunk.id} />}
      {chunk.avatar && <Resident data={data} seed={chunk.id} />}
    </group>
  );
}
