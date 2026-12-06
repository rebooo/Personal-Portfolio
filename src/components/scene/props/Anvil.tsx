import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { Block } from './shared';

export function Anvil() {
  const hot = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => hot.current?.color.setScalar(0.85 + 0.6 * nightFactor.current));
  return (
    <group rotation={[0, Math.PI / 4, 0]}>
      <Block p={[0, 0.12, 0]} s={[0.46, 0.24, 0.46]} c="#6b4a2f" />
      <Block p={[0, 0.3, 0]} s={[0.4, 0.12, 0.26]} c="#2d3036" metal={0.3} rough={0.6} />
      <Block p={[0, 0.4, 0]} s={[0.24, 0.1, 0.2]} c="#3a3d44" metal={0.3} rough={0.6} />
      <Block p={[0, 0.51, 0]} s={[0.6, 0.12, 0.28]} c="#4a4e57" metal={0.35} rough={0.55} />
      <Block p={[0.36, 0.5, 0]} s={[0.16, 0.08, 0.16]} c="#4a4e57" metal={0.35} rough={0.55} />
      <mesh position={[-0.08, 0.6, 0.02]} scale={[0.12, 0.05, 0.1]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial ref={hot} color="#ff6a1a" toneMapped={false} />
      </mesh>
    </group>
  );
}
