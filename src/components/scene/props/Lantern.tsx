import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { motionScale, sceneTime } from '../motion';
import { Block } from './shared';

/** Irregular, gentle flicker: three incommensurate sines, normalised to [-1, 1]. */
function flicker(t: number) {
  return 0.5 * Math.sin(t * 5.3) + 0.3 * Math.sin(t * 8.7 + 1.3) + 0.2 * Math.sin(t * 13.1 + 2.1);
}

export function Lantern() {
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const n = nightFactor.current;
    const f = 1 + 0.08 * motionScale.current * flicker(sceneTime.current); // ±8 %
    glow.current?.color.setScalar((0.75 + 0.7 * n) * f);
    if (light.current) light.current.intensity = (0.4 + 6.6 * n) * f;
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
