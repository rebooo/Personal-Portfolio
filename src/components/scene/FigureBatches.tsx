import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { batchedDepth } from './shadows';

interface Piece {
  node: THREE.Group;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  order: number;
  shadow: boolean;
}

function makeBatch(pieces: Piece[]) {
  const { material, order, shadow } = pieces[0];
  const geometries = [...new Set(pieces.map(p => p.geometry))];
  const vertices = geometries.reduce((sum, g) => sum + g.attributes.position.count, 0);
  const indices = geometries.reduce((sum, g) => sum + (g.index?.count ?? 0), 0);
  const mesh = new THREE.BatchedMesh(pieces.length, vertices, indices, material);
  const ids = new Map(geometries.map(g => [g, mesh.addGeometry(g)]));
  for (const piece of pieces) mesh.addInstance(ids.get(piece.geometry)!);
  // A few dozen boxes each: sending them all is cheaper than testing every limb and re-uploading the draw list per pass.
  mesh.frustumCulled = mesh.perObjectFrustumCulled = false;
  mesh.sortObjects = false;
  mesh.castShadow = shadow;
  mesh.customDepthMaterial = batchedDepth;
  mesh.renderOrder = order;
  mesh.raycast = () => {};
  return { mesh, pieces };
}

const Registry = createContext<{ pieces: Set<Piece>; dirty: boolean } | null>(null);

/** Retain the animation hierarchy, but send the poses for all limbs sharing a material in one batch. */
export function FigureBatches({ children }: { children: ReactNode }) {
  const scene = useThree(s => s.scene);
  const registry = useMemo(() => ({ pieces: new Set<Piece>(), dirty: true }), []);
  useLayoutEffect(() => {
    let batches: ReturnType<typeof makeBatch>[] = [];
    const previous = scene.onBeforeRender;
    function release() {
      for (const { mesh } of batches) {
        scene.remove(mesh);
        mesh.dispose();
      }
    }
    // Three has already updated all world matrices here, including the bobbing parent islands.
    scene.onBeforeRender = function (...args) {
      previous.apply(this, args);
      if (registry.dirty) {
        release();
        registry.dirty = false;
        const groups = new Map<string, Piece[]>();
        for (const piece of registry.pieces) {
          const key = [piece.material.id, piece.order, piece.shadow].join('/');
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key)!.push(piece);
        }
        batches = [...groups.values()].map(makeBatch);
        for (const { mesh } of batches) scene.add(mesh);
      }
      for (const { mesh, pieces } of batches) {
        if (!mesh.material.visible) continue;
        for (let i = 0; i < pieces.length; i++) {
          const { node } = pieces[i];
          let parent: THREE.Object3D | null = node;
          while (parent?.visible) parent = parent.parent;
          mesh.setVisibleAt(i, !parent);
          if (!parent) mesh.setMatrixAt(i, node.matrixWorld);
        }
      }
    };
    return () => {
      registry.dirty = true;
      scene.onBeforeRender = previous;
      release();
    };
  }, [scene, registry]);
  return <Registry.Provider value={registry}>{children}</Registry.Provider>;
}

type PieceProps = Pick<Piece, 'geometry' | 'material'> & Partial<Pick<Piece, 'shadow' | 'order'>>;

export function PieceMesh({ geometry, material, shadow = false, order = 0 }: PieceProps) {
  const registry = useContext(Registry);
  const ref = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    if (!registry || !ref.current) return;
    const piece = { node: ref.current, geometry, material, order, shadow };
    registry.pieces.add(piece);
    registry.dirty = true;
    return () => {
      registry.pieces.delete(piece);
      registry.dirty = true;
    };
  }, [registry, geometry, material, order, shadow]);
  return <group ref={ref} />;
}
