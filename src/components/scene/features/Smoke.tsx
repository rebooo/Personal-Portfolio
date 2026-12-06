import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { cubeCloudGeometry } from '../mesher';
import { motionScale, sceneTime } from '../motion';
import type { Vec3 } from '../voxel';

const PUFFS = 7;
const RISE = 0.25; // world units per second
const LIFE = 3.6; // seconds per puff

const VERT = /* glsl */ `
attribute vec4 aRnd; // x: phase, y: lateral seed, z: size factor, w: drift factor
uniform float uTime;
uniform float uMotion;
uniform float uScale;
uniform vec2 uWind;
varying float vAlpha;
varying float vShade;

void main() {
  float life = ${LIFE.toFixed(2)} * (0.9 + 0.25 * aRnd.z);
  float age = fract(uTime / life + aRnd.x);
  float seconds = age * life;
  // Grows then shrinks to nothing: a pixel puff that never pops in or out.
  float size = uScale * (0.1 + 0.12 * aRnd.z) * pow(sin(3.14159265 * age), 0.85);
  vec3 p = vec3(sin(aRnd.y * 40.0) * 0.045, seconds * ${RISE.toFixed(2)}, cos(aRnd.y * 40.0) * 0.045);
  p.xz += uWind * seconds * (0.06 + 0.05 * aRnd.w);
  p.x += sin(seconds * 1.7 + aRnd.y * 9.0) * 0.02;
  vec3 world = position * size + p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
  vAlpha = uMotion * (1.0 - 0.55 * age) * 0.9;
  vShade = 0.72 + 0.28 * dot(normal, normalize(vec3(0.4, 0.8, 0.35)));
}
`;

const FRAG = /* glsl */ `
uniform float uNight;
varying float vAlpha;
varying float vShade;
void main() {
  vec3 day = vec3(0.70, 0.72, 0.76);
  vec3 night = vec3(0.84, 0.88, 0.97);
  gl_FragColor = vec4(mix(day, night, uNight) * vShade, vAlpha);
}
`;

let sharedGeometry: THREE.BufferGeometry | null = null;
const geometry = () =>
  (sharedGeometry ??= cubeCloudGeometry(PUFFS, (n) => [n / PUFFS + 0.03 * Math.sin(n * 7.3), (n * 0.6180339) % 1, ((n * 0.7548776) % 1), ((n * 0.5698402) % 1)]));

/** Slow rising pixel smoke: ~7 grey cubes per emitter (ONE mesh), GPU-animated; hidden when motion is reduced. */
export function Smoke({ pos, scale = 1 }: { pos: Vec3; scale?: number }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uTime: { value: 0 },
          uMotion: { value: 1 },
          uNight: { value: 0 },
          uScale: { value: scale },
          uWind: { value: new THREE.Vector2(0.7071, -0.7071) },
        },
      }),
    [scale],
  );
  useFrame(() => {
    const u = material.uniforms;
    u.uTime.value = sceneTime.current;
    u.uMotion.value = motionScale.current;
    u.uNight.value = nightFactor.current;
  });
  return <mesh geometry={geometry()} material={material} position={pos} frustumCulled={false} raycast={() => null} renderOrder={2} />;
}
