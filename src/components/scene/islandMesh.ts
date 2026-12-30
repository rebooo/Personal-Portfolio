import { stillLamps } from './features/Props';
import { lampBaker } from './lamps';
import { KIND, boxesGeometry, meshGrid } from './mesher';
import { vineBoxes, vinesGeometry } from './Vines';
import type { ChunkData } from './voxel';

function build(data: ChunkData, merged: boolean) {
  if (!merged) {
    return {
      merged,
      ...meshGrid(data.grid),
      decor: boxesGeometry(data.decor),
      glowDecor: boxesGeometry(data.glowDecor),
      vines: vinesGeometry(data.vines),
      flora: boxesGeometry(data.flora, data.floraSway),
    };
  }
  const meshed = meshGrid(data.grid, {
    boxes: [
      { boxes: data.decor, kind: KIND.box },
      { boxes: data.flora, kind: KIND.flora, extras: data.floraSway },
      { ...vineBoxes(data.vines), kind: KIND.vine },
      { boxes: [...data.glowDecor, ...stillLamps(data.features)], kind: KIND.glowBox },
    ],
    lampAt: lampBaker(data.features),
  });
  return { merged, ...meshed, decor: null, glowDecor: null, vines: null, flora: null };
}

const cache = new WeakMap<ChunkData, ReturnType<typeof build>>();

/** The still geometry of an island, built once. A disposed geometry can be drawn again: Three simply uploads it anew. */
export function islandMesh(data: ChunkData, merged: boolean) {
  let mesh = cache.get(data);
  if (mesh?.merged !== merged) cache.set(data, (mesh = build(data, merged)));
  return mesh;
}
