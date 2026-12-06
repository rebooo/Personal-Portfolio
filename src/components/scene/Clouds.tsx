import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { worldBox } from '../../data/loadChunks';
import { nightFactor } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { mulberry32 } from './voxel';

const geo = new THREE.BoxGeometry(1, 1, 1);
const CLOUD_DAY = new THREE.Color('#ffffff');
const CLOUD_NIGHT = new THREE.Color('#8d9bbd');
// Drift along the camera's screen-right axis; v is the perpendicular (toward the camera).
const D = [Math.SQRT1_2, -Math.SQRT1_2] as const;
const P = [Math.SQRT1_2, Math.SQRT1_2] as const;

interface Cloud {
  boxes: { p: [number, number, number]; s: [number, number, number] }[];
  u: number;
  v: number;
  y: number;
  speed: number;
}

/** Flat blocky white clouds drifting slowly above the island (wrap around). */
export function Clouds() {
  const reduced = useReducedMotion();
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        flatShading: true,
        transparent: true,
        opacity: 0.92,
        emissive: '#ffffff',
        emissiveIntensity: 0.25,
      }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  const groups = useRef<(THREE.Group | null)[]>([]);

  const radius = Math.hypot(worldBox.width, worldBox.depth) / 2;
  const limit = radius + 5;

  const clouds = useMemo<Cloud[]>(() => {
    const rng = mulberry32(2024);
    const count = 3 + Math.floor(rng() * 3);
    return Array.from({ length: count }, (_, n) => {
      const parts = 3 + Math.floor(rng() * 3);
      const w = 1.6 + rng() * 1.4;
      const boxes: Cloud['boxes'] = [{ p: [0, 0, 0], s: [w, 0.3, 0.9 + rng() * 0.4] }];
      for (let i = 1; i < parts; i++) {
        boxes.push({
          p: [(rng() - 0.5) * w * 1.1, rng() < 0.4 ? 0.2 : 0, (rng() - 0.5) * 0.9],
          s: [0.6 + rng() * 0.9, 0.3 + (rng() < 0.4 ? 0.12 : 0), 0.5 + rng() * 0.6],
        });
      }
      return {
        boxes,
        u: -limit + ((n + rng() * 0.6) / count) * limit * 2,
        v: (rng() - 0.5) * radius * 1.7,
        y: 5.8 + rng() * 2,
        speed: 0.12 + rng() * 0.1,
      };
    });
  }, [radius, limit]);

  const place = (g: THREE.Group, c: Cloud) => {
    g.position.set(worldBox.cx + c.u * D[0] + c.v * P[0], c.y, worldBox.cz + c.u * D[1] + c.v * P[1]);
  };

  useLayoutEffect(() => {
    clouds.forEach((c, i) => {
      const g = groups.current[i];
      if (g) place(g, c);
    });
  }, [clouds]);

  useFrame((_, dt) => {
    mat.color.copy(CLOUD_DAY).lerp(CLOUD_NIGHT, nightFactor.current);
    if (reduced) return;
    clouds.forEach((c, i) => {
      const g = groups.current[i];
      if (!g) return;
      c.u += c.speed * Math.min(dt, 0.1);
      if (c.u > limit) c.u = -limit;
      place(g, c);
    });
  });

  return (
    <>
      {clouds.map((c, i) => (
        <group
          key={i}
          ref={(el) => {
            groups.current[i] = el;
          }}
        >
          {c.boxes.map((b, k) => (
            <mesh key={k} geometry={geo} position={b.p} scale={b.s} material={mat} />
          ))}
        </group>
      ))}
    </>
  );
}
