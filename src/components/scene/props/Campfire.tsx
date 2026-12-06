import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { Block } from './shared';

const STONES: [number, number][] = [
  [0.34, 0],
  [0.24, 0.24],
  [0, 0.34],
  [-0.24, 0.24],
  [-0.34, 0],
  [-0.24, -0.24],
  [0, -0.34],
  [0.24, -0.24],
];

export function Campfire() {
  const reduced = useReducedMotion();
  const light = useRef<THREE.PointLight>(null);
  const flames = useRef<(THREE.Mesh | null)[]>([]);
  const mats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  useFrame(({ clock }) => {
    const t = reduced ? 0 : clock.elapsedTime;
    const n = nightFactor.current;
    flames.current.forEach((m, i) => {
      if (!m) return;
      const f = 1 + 0.22 * Math.sin(t * (7 + i * 2.3) + i * 1.7);
      m.scale.y = (0.2 + i * 0.03) * f * (i === 2 ? 0.8 : 1.2);
    });
    mats.current.forEach((m) => m?.color.setScalar(0.9 + 0.5 * n));
    if (light.current) {
      light.current.intensity = n * (6 + (reduced ? 0 : Math.sin(t * 9) * 0.8));
    }
  });

  const flameBase = 0.14;
  return (
    <group>
      {STONES.map(([x, z], i) => (
        <Block key={i} p={[x, 0.07, z]} s={0.14} c={i % 2 ? '#8a8d94' : '#6e7178'} />
      ))}
      <Block p={[0, 0.06, 0.08]} s={[0.5, 0.11, 0.11]} c="#6b4a2f" />
      <Block p={[0, 0.06, -0.08]} s={[0.5, 0.11, 0.11]} c="#4a3322" />
      <Block p={[0.08, 0.17, 0]} s={[0.11, 0.11, 0.5]} c="#5a3d27" />
      {[
        { c: '#ff6a1a', s: 0.2, p: [0, flameBase, 0] },
        { c: '#ffb02e', s: 0.15, p: [0.05, flameBase + 0.08, 0.03] },
        { c: '#ffe08a', s: 0.1, p: [-0.03, flameBase + 0.16, -0.02] },
      ].map((f, i) => (
        <mesh
          key={i}
          ref={(el) => {
            flames.current[i] = el;
          }}
          position={f.p as [number, number, number]}
          scale={[f.s, f.s, f.s]}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial
            ref={(el) => {
              mats.current[i] = el;
            }}
            color={f.c}
            toneMapped={false}
          />
        </mesh>
      ))}
      <pointLight ref={light} position={[0, 0.7, 0]} color="#ff9a3c" intensity={0} distance={6} decay={2} />
    </group>
  );
}
