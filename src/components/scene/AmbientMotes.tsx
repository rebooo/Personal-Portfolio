import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { worldBox } from '../../data/loadChunks';
import { sceneExtents } from './layout';
import { nightFactor } from '../../state/useWorldStore';
import { motionScale, sceneTime } from './motion';
import { mulberry32 } from './voxel';

const COUNT = 64;
/** Vertical volume: from below the deepest underside tips to a little above the tallest surface. */
const Y_LO = sceneExtents().bottom - 0.5;
const Y_HI = sceneExtents().top + 1.5;

const VERT = /* glsl */ `
attribute vec4 aRnd;   // x: phase, y: speed, z: night-visibility, w: size
attribute vec3 aAmp;   // wander amplitude (world units)
uniform float uTime;
uniform float uNight;
uniform float uZoom;
uniform float uDpr;
uniform float uMotion;
varying float vAlpha;
varying vec3 vCol;
varying float vNight;

void main() {
  float t = uTime;
  vec3 p = position;
  // Slow wandering lissajous drift; collapses to the rest position when motion is off.
  p.x += uMotion * (sin(t * 0.21 * aRnd.y + aRnd.x * 6.2831) + 0.4 * sin(t * 0.47 + aRnd.x * 11.0)) * aAmp.x;
  p.y += uMotion * (sin(t * 0.17 * aRnd.y + aRnd.z * 6.2831) + 0.3 * sin(t * 0.39 + aRnd.w * 9.0)) * aAmp.y;
  p.z += uMotion * (cos(t * 0.19 * aRnd.y + aRnd.x * 9.0) + 0.4 * cos(t * 0.43 + aRnd.z * 7.0)) * aAmp.z;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);

  float twinkle = 0.65 + 0.35 * sin(t * (0.7 + aRnd.y) + aRnd.x * 40.0);
  float blink = smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(t * (0.3 + 0.3 * aRnd.y) + aRnd.z * 30.0));
  float firefly = step(aRnd.z, 0.58); // only ~half of the motes are fireflies at night

  vAlpha = mix(0.3 * twinkle, 0.95 * blink * firefly, uNight);
  vCol = mix(vec3(1.0, 0.93, 0.8), vec3(0.78, 1.0, 0.32), uNight);
  vNight = uNight;
  float size = mix(0.055, 0.12, uNight) * (0.6 + 0.8 * aRnd.w);
  // Orthographic camera => no size attenuation; scale by zoom (px / world unit) and pixel ratio.
  gl_PointSize = max(1.5, size * uZoom * uDpr);
}
`;

const FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vCol;
varying float vNight;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  a = mix(a * a, pow(a, 1.6), vNight);
  gl_FragColor = vec4(vCol, vAlpha * a);
}
`;

/** ~64 sparse dust motes (day) / fireflies (night) in a volume around the island: ONE Points, GPU-animated. */
export function AmbientMotes() {
  const geometry = useMemo(() => {
    const rng = mulberry32(777);
    const pos = new Float32Array(COUNT * 3);
    const rnd = new Float32Array(COUNT * 4);
    const amp = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      pos[i * 3] = worldBox.minX - 3 + rng() * (worldBox.width + 6);
      pos[i * 3 + 1] = Y_LO + rng() * (Y_HI - Y_LO);
      pos[i * 3 + 2] = worldBox.minZ - 3 + rng() * (worldBox.depth + 6);
      rnd[i * 4] = rng();
      rnd[i * 4 + 1] = 0.6 + rng() * 0.8;
      rnd[i * 4 + 2] = rng();
      rnd[i * 4 + 3] = rng();
      amp[i * 3] = 0.5 + rng() * 1.1;
      amp[i * 3 + 1] = 0.3 + rng() * 0.6;
      amp[i * 3 + 2] = 0.5 + rng() * 1.1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
    g.setAttribute('aAmp', new THREE.BufferAttribute(amp, 3));
    return g;
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uTime: { value: 0 },
          uNight: { value: 0 },
          uZoom: { value: 80 },
          uDpr: { value: 1 },
          uMotion: { value: 1 },
        },
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((state) => {
    const u = material.uniforms;
    u.uTime.value = sceneTime.current;
    u.uNight.value = nightFactor.current;
    u.uMotion.value = motionScale.current;
    u.uZoom.value = (state.camera as THREE.OrthographicCamera).zoom;
    u.uDpr.value = state.gl.getPixelRatio();
  });

  return <points geometry={geometry} material={material} frustumCulled={false} raycast={() => null} />;
}
