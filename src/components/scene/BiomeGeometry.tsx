import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Chunk } from '../../types/chunk';
import { generateChunk } from './biomes';
import { Features } from './features';
import { stillLamps } from './features/Props';
import { Flora } from './features/Weatherwork';
import { Resident } from './features/Resident';
import { chunkLayout } from './layout';
import { LavaEmbers } from './LavaEmbers';
import { lampBaker } from './lamps';
import { KIND, boxesGeometry, meshGrid } from './mesher';
import { DecorMesh, GlowDecorMesh, GlowMesh, LandMesh, SolidMesh, WaterMesh, useDisposeGeometries } from './VoxelMeshes';
import { HIGH, useQuality } from './quality';
import { SEA_LEVEL } from './skyLayers';
import { Vines, vineBoxes, vinesGeometry } from './Vines';

const _centre = new THREE.Vector3();

/**
 * Procedural visual for a chunk. The grid is meshed once (face-culled) into ONE opaque, ONE emissive and ONE water
 * geometry. Below the `high` tier, props, vines, grass and lamplight fold into the opaque mesh. Features animate separately.
 */
export function BiomeGeometry({ chunk }: { chunk: Chunk }) {
  const level = useQuality();
  const merged = level < HIGH;
  const data = useMemo(() => generateChunk(chunk), [chunk]);
  const meshed = useMemo(() => {
    if (!merged) return meshGrid(data.grid);
    const vines = vineBoxes(data.vines);
    return meshGrid(data.grid, {
      boxes: [
        { boxes: data.decor, kind: KIND.box },
        { boxes: data.flora, kind: KIND.flora, extras: data.floraSway },
        { ...vines, kind: KIND.vine },
        { boxes: [...data.glowDecor, ...stillLamps(data.features)], kind: KIND.glowBox },
      ],
      lampAt: lampBaker(data.features),
    });
  }, [data, merged]);
  const decor = useMemo(() => merged ? null : boxesGeometry(data.decor), [data, merged]);
  const glowDecor = useMemo(() => merged ? null : boxesGeometry(data.glowDecor), [data, merged]);
  const vines = useMemo(() => merged ? null : vinesGeometry(data.vines), [data, merged]);
  const flora = useMemo(() => merged ? null : boxesGeometry(data.flora, data.floraSway), [data, merged]);
  useDisposeGeometries([flora, meshed.solid, meshed.glow, meshed.water, decor, glowDecor, vines]);

  // Everything small that lives here goes unsent while the island is off screen. The land itself stays: Three culls it
  // for the camera, and its long shadows may still reach into view.
  const life = useRef<THREE.Group>(null);
  const reach = useMemo(() => {
    const { cx, cz, elevation, data: d } = chunkLayout(chunk);
    const top = elevation + d.topY + 4;
    const { minX, maxX, minZ, maxZ } = d.bounds;
    const wide = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 1;
    // The lighthouse beam sweeps far beyond its own island.
    return { x: cx, y: (top + SEA_LEVEL) / 2, z: cz, tall: (top - SEA_LEVEL) / 2, wide: d.features.some((f) => f.kind === 'lamp') ? wide + 21 : wide };
  }, [chunk]);
  useFrame(({ camera, size }) => {
    if (!life.current) return;
    const { x, y } = _centre.set(reach.x, reach.y, reach.z).project(camera);
    // Seen at an angle, the island's disc shortens with the sine of the camera's height and its rise with the cosine.
    const sine = camera.matrixWorld.elements[9];
    const high = reach.wide * sine + reach.tall * Math.sqrt(1 - sine * sine);
    life.current.visible = Math.abs(x) < 1 + (2 * reach.wide * camera.zoom) / size.width && Math.abs(y) < 1 + (2 * high * camera.zoom) / size.height;
  });

  return (
    <group>
      {meshed.solid && (merged ? <LandMesh geometry={meshed.solid} /> : <SolidMesh geometry={meshed.solid} />)}
      {decor && <DecorMesh geometry={decor} />}
      {glowDecor && <GlowDecorMesh geometry={glowDecor} />}
      {meshed.glow && <GlowMesh geometry={meshed.glow} />}
      {meshed.water && <WaterMesh geometry={meshed.water} />}
      {vines && <Vines geometry={vines} />}
      {flora && <Flora geometry={flora} />}
      <group ref={life}>
        <Features features={data.features} seed={chunk.id} />
        {level > 0 && data.lavaSurface.length > 0 && <LavaEmbers sources={data.lavaSurface} seed={chunk.id} />}
        {chunk.avatar && <Resident data={data} seed={chunk.id} />}
      </group>
    </group>
  );
}
