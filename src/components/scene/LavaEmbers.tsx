import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../state/useWorldStore';
import { motionScale, sceneTime } from './motion';
import { hashString, mulberry32, type Vec3 } from './voxel';

const VERT = /* glsl */ `
attribute vec4 aRnd; // x: seed, y: speed, z: life, w: size
uniform float uTime;
uniform float uNight;
uniform float uZoom;
uniform float uDpr;
uniform float uMotion;
varying float vAlpha;
varying float vHeat;

float hash(float x) { return fract(sin(x * 127.1) * 43758.5453); }

void main() {
  float life = mix(2.0, 4.0, aRnd.z);
  float t = uTime + aRnd.x * life * 7.0;
  float cyc = floor(t / life);
  float age = (t - cyc * life) / life; // 0..1 over the ember's life

  // Each respawn starts from a slightly different spot on the lava voxel.
  vec2 jit = vec2(hash(aRnd.x * 13.0 + cyc), hash(aRnd.x * 7.0 + cyc * 1.7)) - 0.5;
  float speed = mix(0.3, 0.6, aRnd.y);
  vec3 p = position + vec3(jit.x * 0.36, 0.05, jit.y * 0.36);
  p.y += speed * age * life;
  p.x += sin(age * life * 1.7 + aRnd.x * 9.0) * 0.09;
  p.z += cos(age * life * 1.3 + aRnd.y * 9.0) * 0.09;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);

  // Shrink + fade out; off entirely when motion is reduced (a frozen ember would just look like a speck).
  vAlpha = smoothstep(0.0, 0.1, age) * (1.0 - age) * smoothstep(0.0, 0.6, uMotion);
  vHeat = 1.0 - age;
  float size = 0.1 * (0.6 + 0.8 * aRnd.w) * (1.0 - 0.8 * age * age);
  gl_PointSize = max(1.5, size * uZoom * uDpr);
}
`;

const FRAG = /* glsl */ `
varying float vAlpha;
varying float vHeat;
void main() {
  // Square, slightly soft sprite: reads as a tiny glowing voxel.
  vec2 q = abs(gl_PointCoord - 0.5) * 2.0;
  float e = max(q.x, q.y);
  float a = 1.0 - 0.55 * smoothstep(0.55, 1.0, e);
  vec3 col = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.72, 0.25), vHeat);
  gl_FragColor = vec4(col, vAlpha * a);
}
`;

/**
 * A handful of tiny orange embers rising from a chunk's surface lava voxels, shrinking and fading out over 2–4 s
 * and respawning – ONE Points, animated in the vertex shader. Lives inside the chunk so it bobs with the island.
 */
export function LavaEmbers({ sources, seed }: { sources: Vec3[]; seed: string }) {
  const count = Math.max(6, Math.min(12, Math.round(sources.length * 1.4)));

  const geometry = useMemo(() => {
    const rng = mulberry32(hashString(seed) ^ 0x5bd1e995);
    const pos = new Float32Array(count * 3);
    const rnd = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const s = sources[Math.floor(rng() * sources.length)];
      pos.set(s, i * 3);
      rnd[i * 4] = rng();
      rnd[i * 4 + 1] = rng();
      rnd[i * 4 + 2] = rng();
      rnd[i * 4 + 3] = rng();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
    return g;
  }, [sources, seed, count]);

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
