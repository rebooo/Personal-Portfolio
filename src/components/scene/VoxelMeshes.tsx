import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { VOXEL } from '../../data/loadChunks';
import { nightFactor } from '../../state/useWorldStore';
import { motionScale, sceneTime } from './motion';
import type { GenVoxel } from './voxel';

function fillInstances(mesh: THREE.InstancedMesh, voxels: GenVoxel[]) {
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  voxels.forEach((v, i) => {
    dummy.position.set(v.x, v.y, v.z);
    dummy.scale.setScalar(v.s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(v.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** All lit (non-emissive) voxels of a chunk in ONE draw call. */
export function VoxelMesh({ voxels }: { voxels: GenVoxel[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (ref.current) fillInstances(ref.current, voxels);
  }, [voxels]);
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, voxels.length]}
      castShadow
      receiveShadow
      frustumCulled={false}
    >
      <boxGeometry args={[VOXEL, VOXEL, VOXEL]} />
      <meshStandardMaterial flatShading roughness={0.95} metalness={0} />
    </instancedMesh>
  );
}

/** Pulse angular speed (rad/s): ~5.7 s period. */
const PULSE_SPEED = 1.1;
const PULSE_AMP = 0.12;

/**
 * Emissive voxels (lava, flame, beacon tip). Unlit so the authored colours stay vivid;
 * brightness is a colour multiplier that rises with the night factor (lava keeps a
 * baseline glow by day). Lava-coloured voxels additionally pulse slowly, with a phase that follows
 * their WORLD position so neighbouring cracks never blink in unison (injected via onBeforeCompile;
 * still ONE draw call).
 */
export function GlowMesh({ voxels }: { voxels: GenVoxel[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uAmp: { value: 0 } }), []);
  const mat = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ toneMapped: false });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uAmp = uniforms.uAmp;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vPhase;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec4 pulseOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 pulseOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif
          vPhase = pulseOrigin.x * 0.8 + pulseOrigin.z * 0.6 + pulseOrigin.y * 0.5;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uAmp;\nvarying float vPhase;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // Orange/red lava only (not the cyan beacon tip): the red channel dominates.
          float isLava = step(diffuseColor.b + 0.02, diffuseColor.r);
          diffuseColor.rgb *= 1.0 + isLava * uAmp * sin(uTime * ${PULSE_SPEED.toFixed(2)} + vPhase);`,
        );
    };
    return m;
  }, [uniforms]);
  useEffect(() => () => mat.dispose(), [mat]);

  useLayoutEffect(() => {
    if (ref.current) fillInstances(ref.current, voxels);
  }, [voxels]);

  useFrame(() => {
    mat.color.setScalar(0.92 + 0.5 * nightFactor.current);
    uniforms.uTime.value = sceneTime.current;
    uniforms.uAmp.value = PULSE_AMP * motionScale.current;
  });

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, voxels.length]} material={mat} frustumCulled={false}>
      <boxGeometry args={[VOXEL, VOXEL, VOXEL]} />
    </instancedMesh>
  );
}
