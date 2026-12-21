import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { boxesGeometry } from './mesher';
import { motionScale, sceneTime } from './motion';
import type { DecorBox, VineStrand } from './voxel';

const SEG = 0.46; // segment length
const uniforms = { uTime: { value: 0 }, uMotion: { value: 0 } };

/** Very gentle sway that grows with the distance from the attachment point; frozen when motion is off. */
const material = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uMotion = uniforms.uMotion;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSway;\nuniform float uTime;\nuniform float uMotion;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float below = max(0.0, aSway.y - position.y);
        transformed.x += sin(uTime * 1.1 + aSway.x + below * 0.9) * 0.032 * below * uMotion;
        transformed.z += cos(uTime * 0.9 + aSway.x * 1.3 + below * 0.7) * 0.022 * below * uMotion;`,
      );
  };
  return m;
})();

/** Merge a chunk's strands into one geometry (each segment a ~0.18-wide box with a sway attribute). */
export function vineBoxes(strands: VineStrand[]) {
  const boxes: DecorBox[] = [];
  const extras: [number, number][] = [];
  strands.forEach((v, n) => {
    for (let s = 0; s < v.segs; s++) {
      const w = 0.2 - s * 0.012;
      const zig = (s % 2 ? 1 : -1) * 0.018 * (n % 2 ? 1 : -1);
      boxes.push({ p: [v.x + zig, v.y - (s + 0.5) * SEG, v.z], s: [w, SEG, w], c: s === v.segs - 1 ? lighten(v.color) : v.color });
      extras.push([v.phase, v.y]);
    }
  });
  return { boxes, extras };
}

export function vinesGeometry(strands: VineStrand[]) {
  const { boxes, extras } = vineBoxes(strands);
  return boxesGeometry(boxes, extras);
}

function lighten(c: number) {
  const r = Math.min(255, ((c >> 16) & 255) + 24);
  const g = Math.min(255, ((c >> 8) & 255) + 24);
  const b = Math.min(255, (c & 255) + 10);
  return (r << 16) | (g << 8) | b;
}

/** Hanging vines / roots of one chunk: ONE draw call, no shadows. */
export function Vines({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    uniforms.uTime.value = sceneTime.current;
    uniforms.uMotion.value = motionScale.current;
  });
  return <mesh geometry={geometry} material={material} frustumCulled={false} raycast={() => null} />;
}
