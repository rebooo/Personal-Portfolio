import { useEffect, useLayoutEffect, useRef } from 'react';
import { advance, useThree, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { breathe } from './breathe';

/** Draw regardless after this long. The first frame then waits for the remaining shaders, as it would have anyway. */
const LIMIT_MS = 2000;
/** Longest stretch of preparation between two chances to paint. */
const SLICE_MS = 8;

/** Missing from Three's types. */
type Program = THREE.WebGLProgram & { isReady: () => boolean };

/** Stands in for the depth material Three keeps to itself. Equal settings share one program, so this must stay alive. */
const plainDepth = new THREE.MeshDepthMaterial();

/** A mesh without its children, optionally in another material. */
const alone = (mesh: THREE.Mesh, material = mesh.material): THREE.Mesh =>
  Object.create(mesh, { children: { value: [] }, material: { value: material } });

/**
 * Three picks a program by material, kind of mesh, light and shadow counts, and output. All of these must match the
 * real draws, or everything compiles twice: hence the complete scene as lighting, the figure batches in place, and
 * the canvas as output for materials but a render target for shadow casters.
 */
async function compile(get: () => RootState, wanted: () => boolean) {
  const { gl, scene, camera, clock, internal } = get();
  const lost = () => gl.getContext().isContextLost();
  let since = performance.now();
  const pause = async () => {
    if (performance.now() - since < SLICE_MS) return;
    await breathe();
    since = performance.now();
  };

  // One frame without the final draw: every material gets its opening state, and the sky and sea paint their textures.
  internal.priority++;
  try {
    advance(clock.elapsedTime + 1 / 60, true, get());
  } finally {
    internal.priority--;
  }
  // The figures are batched just before a draw (FigureBatches.tsx).
  scene.onBeforeRender(gl, scene, camera, null as never, null as never, null as never);
  await pause();

  // Hidden objects count too: whatever shows up later must not stop the scene then.
  const targets = new Map<string, THREE.Mesh>();
  const casters = new Map<THREE.Material, THREE.Mesh>();
  scene.traverse((o) => {
    const mesh = o as THREE.InstancedMesh & THREE.BatchedMesh;
    if (!(mesh.isMesh || (o as THREE.Points).isPoints) || mesh.userData.unseen) return;
    const material = mesh.material as THREE.Material | THREE.Material[];
    const { normal, color } = mesh.geometry.attributes;
    const key = [[material].flat().map((m) => m.id), !!mesh.isInstancedMesh, !!mesh.instanceColor, !!mesh.isBatchedMesh, !!normal, color?.itemSize].join('/');
    if (!targets.has(key)) targets.set(key, mesh);
    const depth = mesh.customDepthMaterial ?? plainDepth;
    if (mesh.castShadow && !casters.has(depth)) casters.set(depth, mesh);
  });
  for (const mesh of targets.values()) {
    if (!wanted() || lost()) return;
    gl.compile(alone(mesh), camera, scene);
    await pause();
  }
  if (gl.shadowMap.enabled) {
    const target = new THREE.WebGLRenderTarget(1, 1);
    for (const [depth, mesh] of casters) {
      if (!wanted() || lost()) break;
      // As in WebGLShadowMap: casters draw their far side.
      const { side, shadowSide } = [mesh.material].flat()[0];
      depth.side = shadowSide ?? (side === THREE.DoubleSide ? side : side === THREE.BackSide ? THREE.FrontSide : THREE.BackSide);
      gl.setRenderTarget(target);
      gl.compile(alone(mesh, depth), camera, scene);
      gl.setRenderTarget(null);
      await pause();
    }
    target.dispose();
  }

  const programs = () => (gl.info.programs ?? []) as unknown as Program[];
  while (wanted() && !lost() && programs().some((p) => !p.isReady())) await new Promise((r) => setTimeout(r, 10));
  // Looking up uniforms asks the driver for every one of them. Do that here as well, a few programs at a time.
  for (const program of [...programs()]) {
    if (!wanted() || lost()) return;
    program.getUniforms();
    program.getAttributes();
    await pause();
  }
}

/**
 * Holds every frame until the whole scene is mounted and its shaders are linked in the background. Returns a ref that
 * turns true when drawing starts. Must sit inside `FrameDriver`, which picks up `advance` after its children mount.
 */
export function useWarmUp(mounted: boolean) {
  const get = useThree((s) => s.get);
  const warm = useRef(false);
  useLayoutEffect(() => {
    const { advance: draw, clock, set } = get();
    set({
      advance: (time, effects) => {
        if (warm.current) draw(time, effects);
        else clock.elapsedTime = time; // so the first real frame is not one long step
      },
    });
    return () => set({ advance: draw });
  }, [get]);
  useEffect(() => {
    if (!mounted || warm.current) return;
    let live = true;
    const open = () => {
      if (live) warm.current = true;
    };
    const timer = window.setTimeout(open, LIMIT_MS);
    // Whatever fails here fails again, visibly, in the first real frame.
    compile(get, () => live && !warm.current).catch(() => {}).finally(open);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [get, mounted]);
  return warm;
}
