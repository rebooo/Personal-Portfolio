import { chunks } from '../../data/loadChunks';
import { advanceArrival } from '../ui/arrival';
import { breathe } from './breathe';
import type { Graphics } from './graphics';
import { islandMesh } from './islandMesh';
import { chunkLayout } from './layout';
import { HIGH, deviceTier } from './quality';

/**
 * Generates and meshes one island per task, then hands over the scene, which finds everything in the caches.
 * Several scene modules read the layouts as they load, so those come first. The rest downloads during the meshing.
 */
export async function loadWorld(graphics: Graphics) {
  for (const chunk of chunks) {
    chunkLayout(chunk);
    await breathe();
  }
  const scene = import('./WorldCanvas').then((world) => {
    advanceArrival(65);
    return world;
  });
  scene.catch(() => {}); // Reported by the return below, once the meshing is done.
  const merged = deviceTier(graphics) < HIGH;
  for (const chunk of chunks) {
    islandMesh(chunkLayout(chunk).data, merged);
    await breathe();
  }
  return scene;
}
