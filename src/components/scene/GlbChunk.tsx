import { useLayoutEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { CHUNK_SIZE } from '../../data/loadChunks';
import { resolveAsset } from '../../lib/links';

/** Loads a .glb and scales/centres it to fit the chunk bounds, resting on y = 0. */
export function GlbChunk({ url }: { url: string }) {
  const { scene } = useGLTF(resolveAsset(url));
  const object = useMemo(() => {
    const root = scene.clone(true);
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    const s = Math.min(CHUNK_SIZE / Math.max(size.x, 1e-3), CHUNK_SIZE / Math.max(size.z, 1e-3));
    root.scale.multiplyScalar(s);
    const box = new THREE.Box3().setFromObject(root);
    const center = box.getCenter(new THREE.Vector3());
    root.position.set(-center.x, -box.min.y, -center.z);
    return root;
  }, [scene]);
  // Loading may finish after a reduced-motion map has gone to sleep.
  useLayoutEffect(() => { window.dispatchEvent(new Event('map-loaded')); }, [object]);
  return <primitive object={object} />;
}
