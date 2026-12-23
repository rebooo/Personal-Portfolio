import { useEffect, useMemo, useRef } from 'react';
import { IslandLight } from '../FigureBatches';
import { HIGH, useQuality } from '../quality';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { motionScale, sceneTime, smoothstep01 } from '../motion';
import type { Vec3 } from '../voxel';

const REACH = 21;
/** Seconds per turn: a real, patient light. */
const TURN = 16;

/** Two opposed fans of light, wide open at the far end, built from a few crossed blades so they have body. */
function fans() {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const dir of [1, -1]) {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI;
      const [y, z] = [Math.sin(a), Math.cos(a)];
      const base = pos.length / 3;
      for (const [x, r, v] of [[0.25, 0.2, 0], [REACH, 1.9, 1]] as const) {
        pos.push(dir * x, y * r * 0.62 - v * 0.9, z * r, dir * x, -y * r * 0.62 - v * 0.9, -z * r);
        uv.push(0, v, 1, v);
      }
      idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** The lighthouse lamp: it wakes with the dusk and sweeps the sea all night, warming whatever it passes. */
export function Lamp({ pos }: { pos: Vec3 }) {
  const turn = useRef<THREE.Group>(null);
  const lights = useQuality() === HIGH;
  const power = useRef(0);
  const flare = useRef<THREE.Group>(null);
  const geometry = useMemo(fans, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uPower: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: /* glsl */ `
          uniform float uPower; varying vec2 vUv;
          void main() {
            float across = 1. - abs(vUv.x * 2. - 1.);
            float a = pow(across, 1.6) * pow(1. - vUv.y, 1.35) * smoothstep(0., .03, vUv.y);
            gl_FragColor = vec4(1., .86, .56, a * uPower);
          }`,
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
  useFrame(({ camera }) => {
    const n = nightFactor.current;
    const a = 0.5 + (sceneTime.current * Math.PI * 2) / TURN;
    if (turn.current) turn.current.rotation.y = a;
    // Pointing at the visitor, a beam has no side to show: it fades, and the lens flares instead.
    const e = camera.matrixWorld.elements;
    const facing = Math.abs(Math.cos(a) * e[8] - Math.sin(a) * e[10]) / Math.hypot(e[8], e[10]);
    material.uniforms.uPower.value = (0.04 + 0.37 * n) * (1 - smoothstep01((facing - 0.72) / 0.2));
    if (flare.current) {
      flare.current.quaternion.copy(camera.quaternion);
      const open = smoothstep01((facing - 0.86) / 0.13);
      flare.current.visible = open > 0;
      flare.current.scale.setScalar(0.001 + (0.5 + 1.5 * n) * open);
    }
    if (lights) power.current = (1.5 + 15 * n) * (1 + 0.06 * motionScale.current * Math.sin(sceneTime.current * 2.3));
  });
  return (
    <group position={pos}>
      <group ref={turn}>
        <mesh geometry={geometry} material={material} frustumCulled={false} raycast={() => null} renderOrder={5} />
      </group>
      <group ref={flare}>
        {[0, Math.PI / 4].map((r) => (
          <mesh key={r} rotation={[0, 0, r]} position={[0, 0, 0.8]} raycast={() => null} renderOrder={6}>
            <planeGeometry args={r ? [1.5, 1.5] : [3.4, 3.4]} />
            <shaderMaterial
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              vertexShader="varying vec2 vUv; void main() { vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }"
              fragmentShader="varying vec2 vUv; void main() { vec2 q = abs(vUv); float star = max(0., 1. - q.x - q.y * 14.) + max(0., 1. - q.y - q.x * 14.); float core = pow(max(0., 1. - length(vUv)), 3.); gl_FragColor = vec4(1., .88, .6, min(1., star * .8 + core)); }"
            />
          </mesh>
        ))}
      </group>
      {lights && <IslandLight power={power} color="#ffd68a" distance={9} decay={1.8} />}
    </group>
  );
}
