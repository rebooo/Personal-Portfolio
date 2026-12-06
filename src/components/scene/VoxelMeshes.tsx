import { useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../state/useWorldStore';
import { motionScale, sceneTime } from './motion';

/**
 * Materials shared by every chunk (module-level: never disposed, they live as long as the page).
 * Geometry comes pre-baked from the mesher with per-vertex colours.
 */

const solidMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });

/** Pulse angular speed (rad/s): ~5.7 s period. */
const PULSE_SPEED = 1.1;
const PULSE_AMP = 0.12;
const glowUniforms = { uTime: { value: 0 }, uAmp: { value: 0 } };

/**
 * Emissive voxels (lava, magma, glowing caps). Unlit so the authored colours stay vivid; brightness is a colour
 * multiplier that rises with the night factor. Lava-coloured voxels additionally pulse slowly. The pulse phase
 * follows the voxel's WORLD position (so neighbouring cracks never blink in unison) unless the mesher supplied an
 * explicit phase (the lava stream, whose phase falls along the flow so it reads as a slow downhill wave).
 */
const glowMaterial = (() => {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = glowUniforms.uTime;
    shader.uniforms.uAmp = glowUniforms.uAmp;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aCentre;\nattribute vec2 aPhase;\nvarying float vPhase;\nvarying vec2 vLavaUV;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 pulseOrigin = (modelMatrix * vec4(aCentre, 1.0)).xyz;
        vLavaUV = abs(normal.y) > 0.5 ? position.xz : vec2(position.x + position.z, position.y);
        float worldPhase = pulseOrigin.x * 0.8 + pulseOrigin.z * 0.6 + pulseOrigin.y * 0.5;
        vPhase = mix(worldPhase, aPhase.x, aPhase.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uAmp;\nvarying float vPhase;\nvarying vec2 vLavaUV;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Orange / red lava only (not the cyan beacon block or the warm lamp caps): red dominates, green stays low.
        float isLava = step(diffuseColor.b + 0.02, diffuseColor.r) * step(diffuseColor.g, diffuseColor.r * 0.58);
        if (isLava > 0.5) {
          // Four square texels per voxel. Rising phase carries the hot seams down vertical faces.
          vec2 pixel = floor(vLavaUV * 8.0);
          float row = pixel.y * 0.65 + uTime * 0.52;
          float channel = sin(pixel.x * 0.81 + 0.55 * sin(row * 0.68));
          float heat = sin(row + 1.6 * channel) + 0.48 * channel;
          // Let fine veins merge into the base orange once a screen pixel spans multiple texels.
          vec2 footprint = fwidth(vLavaUV * 8.0);
          float detail = 1.0 - smoothstep(0.55, 1.8, max(footprint.x, footprint.y));
          vec3 magma = mix(diffuseColor.rgb, vec3(0.48, 0.038, 0.008), detail * 0.84 * smoothstep(0.2, 1.05, -heat));
          diffuseColor.rgb = mix(magma, vec3(1.0, 0.68, 0.09), detail * 0.85 * smoothstep(0.52, 1.23, heat));
          diffuseColor.rgb *= 1.0 + uAmp * 0.5 * sin(uTime * ${PULSE_SPEED.toFixed(2)} + vPhase);
        }
        // Cool glow (beacon block, crystals) breathes a little too.
        float isCool = step(diffuseColor.r + 0.08, diffuseColor.b);
        diffuseColor.rgb *= 1.0 + isCool * uAmp * 0.8 * sin(uTime * 1.15 + vPhase);`,
      );
  };
  return m;
})();

/**
 * Emissive sub-voxel boxes (lantern glass, windows, rune glyphs, crystals): unlit, brighter at night. Cool (cyan / violet)
 * colours additionally breathe slowly, so rune plates and crystals pulse; the phase follows the world position.
 */
const glowDecorMaterial = (() => {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = glowUniforms.uTime;
    shader.uniforms.uAmp = glowUniforms.uAmp;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPhase;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp = modelMatrix * vec4(position, 1.0);\nvPhase = wp.x * 0.9 + wp.z * 0.7 + wp.y * 0.4;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uAmp;\nvarying float vPhase;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float isCool = step(diffuseColor.r + 0.08, diffuseColor.b);
        diffuseColor.rgb *= 1.0 + isCool * uAmp * 1.6 * sin(uTime * 1.15 + vPhase);`,
      );
  };
  return m;
})();

const waterUniforms = { uTime: { value: 0 } };
/** Translucent pond water with a faint, slow brightness shimmer (driven by the frozen-able scene clock). */
const waterMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    roughness: 0.18,
    metalness: 0,
    depthWrite: false,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWater;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWater = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vWater;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float shimmer = sin(vWater.x * 3.3 + uTime * 1.3) * sin(vWater.y * 2.9 - uTime) + 0.5 * sin((vWater.x + vWater.y) * 5.5 + uTime * 1.8);
        diffuseColor.rgb *= 1.0 + 0.09 * shimmer;
        diffuseColor.a *= 1.0 + 0.06 * shimmer;`,
      );
  };
  return m;
})();

/** Opaque grid voxels of a chunk (face-culled, ambient-occluded): ONE draw call. */
export function SolidMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  return (
    <mesh geometry={geometry} material={solidMaterial} castShadow receiveShadow frustumCulled={false} raycast={() => null} />
  );
}

/** Small lit boxes of a chunk (props, flowers, fences …), merged: ONE draw call. */
export function DecorMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  return (
    <mesh geometry={geometry} material={solidMaterial} castShadow receiveShadow frustumCulled={false} raycast={() => null} />
  );
}

/** Emissive grid voxels of a chunk: ONE draw call. */
export function GlowMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    glowMaterial.color.setScalar(0.92 + 0.5 * nightFactor.current);
    glowUniforms.uTime.value = sceneTime.current;
    glowUniforms.uAmp.value = PULSE_AMP * motionScale.current;
  });
  return <mesh geometry={geometry} material={glowMaterial} frustumCulled={false} raycast={() => null} />;
}

/** Emissive sub-voxel boxes of a chunk: ONE draw call. */
export function GlowDecorMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    glowDecorMaterial.color.setScalar(0.95 + 0.5 * nightFactor.current);
  });
  return <mesh geometry={geometry} material={glowDecorMaterial} frustumCulled={false} raycast={() => null} />;
}

/** Translucent water voxels of a chunk: ONE draw call. */
export function WaterMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    waterUniforms.uTime.value = sceneTime.current;
  });
  return <mesh geometry={geometry} material={waterMaterial} frustumCulled={false} raycast={() => null} renderOrder={1} />;
}

/** Dispose geometries when the owning chunk unmounts. */
export function useDisposeGeometries(geos: (THREE.BufferGeometry | null)[]) {
  useEffect(
    () => () => {
      geos.forEach((g) => g?.dispose());
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    geos,
  );
}
