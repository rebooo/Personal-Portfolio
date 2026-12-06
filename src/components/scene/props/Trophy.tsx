import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { motionScale, sceneTime } from '../motion';
import { Block } from './shared';

const GOLD = '#e6b422';
const HOVER_PERIOD = 3; // s
const HOVER_AMP = 0.05;
const SPIN = 0.45; // rad/s

/** The gold cup hovers gently above its pedestal and slowly turns about y. */
export function Trophy() {
  const cup = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = cup.current;
    if (!g) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    // Rests on the pedestal (y = 0) when motion is off; otherwise bobs ±0.05 around a 0.05 lift.
    g.position.y = ms * HOVER_AMP * (1 + Math.sin(t * ((Math.PI * 2) / HOVER_PERIOD)));
    g.rotation.y = t * SPIN;
  });
  return (
    <group rotation={[0, Math.PI / 4, 0]}>
      <Block p={[0, 0.1, 0]} s={[0.5, 0.2, 0.5]} c="#5a5d66" />
      <group ref={cup}>
        <Block p={[0, 0.25, 0]} s={[0.32, 0.1, 0.32]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
        <Block p={[0, 0.4, 0]} s={[0.1, 0.2, 0.1]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
        <Block p={[0, 0.65, 0]} s={[0.36, 0.3, 0.36]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
        <Block p={[0.24, 0.68, 0]} s={[0.1, 0.16, 0.08]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
        <Block p={[-0.24, 0.68, 0]} s={[0.1, 0.16, 0.08]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
      </group>
    </group>
  );
}
