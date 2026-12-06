import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { linearRGB } from '../mesher';
import { motionScale, sceneTime } from '../motion';
import type { GlowSprite } from '../voxel';

const VERT = /* glsl */ `
attribute vec3 aColor;
attribute vec4 aInfo; // x: size (world units), y: mode (0 flicker, 1 pulse, 2 steady), z: phase, w: brightness by day
uniform float uTime;
uniform float uMotion;
uniform float uNight;
uniform float uZoom;
uniform float uDpr;
varying vec3 vCol;
varying float vA;
void main() {
  float t = uTime + aInfo.z;
  float flick = 0.5 * sin(t * 5.3) + 0.3 * sin(t * 8.7 + 1.3) + 0.2 * sin(t * 13.1 + 2.1);
  float k = 1.0;
  if (aInfo.y < 0.5) k = 1.0 + 0.16 * uMotion * flick;
  else if (aInfo.y < 1.5) k = 1.0 + 0.22 * uMotion * sin(t * 1.15);
  float level = mix(aInfo.w, 1.0, uNight);
  vCol = aColor;
  vA = level * k * mix(0.55, 0.85, uNight);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aInfo.x * (0.94 + 0.08 * k) * uZoom * uDpr, 2.0, 220.0);
}
`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  gl_FragColor = vec4(vCol, vA * a * a * 0.8);
}
`;

/**
 * Soft additive glow billboards (lanterns, windows, braziers, rune plates, crystals) of one chunk: ONE Points, no real
 * lights. Warm ones flicker, runes / crystals pulse slowly; all of it freezes with motion (`uMotion`). By day they are a
 * faint halo, at night they bloom.
 */
export function GlowSprites({ items }: { items: GlowSprite[] }) {
  const geometry = useMemo(() => {
    const n = items.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const info = new Float32Array(n * 4);
    items.forEach((s, i) => {
      pos.set(s.p, i * 3);
      col.set(linearRGB(s.color), i * 3);
      info.set([s.size, s.mode, s.phase, s.day], i * 4);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
    return g;
  }, [items]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uNight: { value: 0 }, uZoom: { value: 80 }, uDpr: { value: 1 } },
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
    u.uMotion.value = motionScale.current;
    u.uNight.value = nightFactor.current;
    u.uZoom.value = (state.camera as THREE.OrthographicCamera).zoom;
    u.uDpr.value = state.gl.getPixelRatio();
  });
  return <points geometry={geometry} material={material} frustumCulled={false} raycast={() => null} renderOrder={3} />;
}
