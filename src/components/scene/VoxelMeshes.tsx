import { useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../state/useWorldStore';
import { useQuality } from './quality';
import { motionScale, sceneTime } from './motion';

/**
 * Materials shared by every chunk (module-level: never disposed, they live as long as the page).
 * Geometry comes pre-baked from the mesher with per-vertex colours.
 */

const matte = new THREE.MeshLambertMaterial({ vertexColors: true });
const decorMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });

/**
 * Terrain and structures, painted at 8 × 8 pixels per voxel: a fine grain, a one-pixel highlight along every open edge
 * (so forms read as carved, not as a pile of tinted cubes), worn courses in stone, and turf that hangs over the soil
 * in uneven tufts. Everything finer than a screen pixel fades out, so distant islands stay clean.
 */
const solidMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aUv;
        attribute vec4 aRim;
        attribute vec4 aTurf;
        varying vec2 vFace;
        varying vec4 vRim, vTurf;
        varying vec3 vCell;
        varying float vUp;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFace = aUv;
        vRim = aRim;
        vTurf = aTurf;
        vCell = position * 2.0 - normal * 0.5;
        vUp = normal.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vFace;
        varying vec4 vRim, vTurf;
        varying vec3 vCell;
        varying float vUp;
        float grain(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 px = min(floor(vFace * 8.0), 7.0);
          vec3 cell = floor(vCell + 0.001);
          vec2 foot = fwidth(vFace * 8.0);
          float fine = 1.0 - smoothstep(0.35, 1.0, max(foot.x, foot.y));
          float n = grain(cell + vec3(px, vUp * 3.0) * 0.137);
          float green = step(diffuseColor.r * 1.12, diffuseColor.g) * step(diffuseColor.b * 1.3, diffuseColor.g);
          if (vTurf.a > 0.5) {
            float hang = 1.0 + floor(grain(vec3(cell.x + cell.z * 3.1, cell.y, px.x)) * 3.6);
            if (px.y >= 8.0 - hang) { diffuseColor.rgb = vTurf.rgb * 0.9; green = 1.0; }
            else if (px.y >= 7.0 - hang) diffuseColor.rgb *= 0.72;
          }
          diffuseColor.rgb *= 1.0 + (n - 0.5) * 0.13 * fine;
          // Blades catch the light; stone and soil show worn courses.
          diffuseColor.rgb *= 1.0 + green * step(0.92, n) * 0.22 * fine;
          if (abs(vUp) < 0.5) diffuseColor.rgb *= 1.0 - (1.0 - green) * step(px.y, 0.5) * 0.14 * fine;
          // Open edges.
          vec4 near = vec4(step(vFace.x * 8.0, 1.0), step(7.0, vFace.x * 8.0), step(vFace.y * 8.0, 1.0), step(7.0, vFace.y * 8.0)) * step(0.5, vRim);
          float edge = max(max(near.x, near.y), max(near.w, near.z * step(0.5, vUp)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.22 + 0.012, edge * (vUp > 0.5 ? 0.85 : 0.55) * mix(0.5, 1.0, fine));
        }`,
      );
  };
  return m;
})();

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

function selectFaces(_renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera, geometry: THREE.BufferGeometry) {
  const ranges = geometry.userData.ranges;
  if (!ranges) return;
  const e = camera.matrixWorld.elements;
  const x = e[8], z = e[10];
  const sector = Math.abs(x) < 0.025 || Math.abs(z) < 0.025 ? 0 : 1 + (x > 0 ? 2 : 0) + (z > 0 ? 1 : 0);
  geometry.setDrawRange(ranges[sector].start, ranges[sector].count);
}

/** Opaque grid voxels of a chunk (face-culled, ambient-occluded): ONE draw call. */
export function SolidMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  const material = useQuality() >= 3 ? solidMaterial : matte;
  return (
    <mesh geometry={geometry} material={material} onBeforeRender={selectFaces} castShadow receiveShadow raycast={() => null} />
  );
}

/** Small lit boxes of a chunk (props, flowers, fences …), merged: ONE draw call. */
export function DecorMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  const material = useQuality() >= 3 ? decorMaterial : matte;
  return (
    <mesh geometry={geometry} material={material} castShadow receiveShadow raycast={() => null} />
  );
}

/** Emissive grid voxels of a chunk: ONE draw call. */
export function GlowMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    glowMaterial.color.setScalar(0.92 + 0.5 * nightFactor.current);
    glowUniforms.uTime.value = sceneTime.current;
    glowUniforms.uAmp.value = PULSE_AMP * motionScale.current;
  });
  return <mesh geometry={geometry} material={glowMaterial} raycast={() => null} />;
}

/** Emissive sub-voxel boxes of a chunk: ONE draw call. */
export function GlowDecorMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    glowDecorMaterial.color.setScalar(0.95 + 0.5 * nightFactor.current);
  });
  return <mesh geometry={geometry} material={glowDecorMaterial} raycast={() => null} />;
}

/** Translucent water voxels of a chunk: ONE draw call. */
export function WaterMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    waterUniforms.uTime.value = sceneTime.current;
  });
  return <mesh geometry={geometry} material={waterMaterial} raycast={() => null} renderOrder={1} />;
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
