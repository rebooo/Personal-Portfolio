import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { Block } from './shared';

export function Lantern() {
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const n = nightFactor.current;
    glow.current?.color.setScalar(0.75 + 0.7 * n);
    if (light.current) light.current.intensity = n * 7;
  });
  return (
    <group>
      <Block p={[0, 0.06, 0]} s={[0.3, 0.12, 0.3]} c="#5d5f66" />
      <Block p={[0, 0.5, 0]} s={[0.1, 0.8, 0.1]} c="#3a3d44" metal={0.3} rough={0.6} />
      <Block p={[0, 0.94, 0]} s={[0.3, 0.06, 0.3]} c="#2d3036" />
      <mesh position={[0, 1.1, 0]} scale={[0.22, 0.26, 0.22]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial ref={glow} color="#ffd27a" toneMapped={false} />
      </mesh>
      <Block p={[0, 1.27, 0]} s={[0.3, 0.07, 0.3]} c="#2d3036" />
      <pointLight ref={light} position={[0, 1.1, 0]} color="#ffc46b" intensity={0} distance={6} decay={2} />
    </group>
  );
}
