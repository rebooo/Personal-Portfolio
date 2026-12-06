import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldBox } from '../../data/loadChunks';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { motionScale, sceneDt, smoothstep01 } from './motion';
import { mulberry32 } from './voxel';

const CLOUD_DAY = new THREE.Color('#ffffff');
const CLOUD_NIGHT = new THREE.Color('#7f8fb6');
const BASE_OPACITY = 0.92;
/** Opacity multiplier while a chunk is focused, so low clouds never hide the zoomed-in chunk. */
const FOCUS_VEIL = 0.12;
/** Fraction of the travel length over which a cloud fades in (after wrapping) and out (before wrapping). */
const FADE_FRAC = 0.15;
// One wind direction for every cloud (unit vector in xz).
const WIND_X = Math.SQRT1_2;
const WIND_Z = -Math.SQRT1_2;
// Perpendicular (cross-wind) axis.
const SIDE_X = Math.SQRT1_2;
const SIDE_Z = Math.SQRT1_2;

interface Cloud {
  geometry: THREE.BufferGeometry;
  /** Position along the wind, in [-limit, limit]. */
  u: number;
  /** Cross-wind offset. */
  v: number;
  y: number;
  speed: number;
  scale: number;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

/** Merge a handful of blocks into ONE geometry (one draw call per cloud). */
function buildCloudGeometry(rng: () => number): THREE.BufferGeometry {
  const parts = 3 + Math.floor(rng() * 3);
  const w = 1.6 + rng() * 1.4;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pieces: THREE.BufferGeometry[] = [];
  const add = (p: [number, number, number], s: [number, number, number]) => {
    const g = unitBox.clone();
    g.applyMatrix4(m.compose(new THREE.Vector3(...p), q, new THREE.Vector3(...s)));
    pieces.push(g);
  };
  add([0, 0, 0], [w, 0.3, 0.9 + rng() * 0.4]);
  for (let i = 1; i < parts; i++) {
    add(
      [(rng() - 0.5) * w * 1.1, rng() < 0.4 ? 0.2 : 0, (rng() - 0.5) * 0.9],
      [0.6 + rng() * 0.9, 0.3 + (rng() < 0.4 ? 0.12 : 0), 0.5 + rng() * 0.6],
    );
  }
  const merged = mergeGeometries(pieces, false);
  pieces.forEach((g) => g.dispose());
  return merged;
}

/**
 * Blocky clouds drifting along a single wind direction at their own speed / altitude / scale. They wrap
 * across a box larger than the island and fade in/out over the last 15 % of the travel, so they never pop.
 */
export function Clouds() {
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const veil = useRef(1);

  const radius = Math.hypot(worldBox.width, worldBox.depth) / 2;
  const limit = radius + 9;

  const clouds = useMemo<Cloud[]>(() => {
    const rng = mulberry32(2024);
    const count = 5 + Math.floor(rng() * 2);
    return Array.from({ length: count }, (_, n) => ({
      geometry: buildCloudGeometry(rng),
      // Start spread over the middle of the travel so every cloud is fully visible on load.
      u: -limit * 0.7 + ((n + rng() * 0.5) / count) * limit * 1.4,
      v: (rng() - 0.5) * radius * 2.2,
      y: 5.4 + rng() * 3.4,
      speed: 0.15 + rng() * 0.3,
      scale: 0.8 + rng() * 0.7,
    }));
  }, [radius, limit]);

  const materials = useMemo(
    () =>
      clouds.map(
        () =>
          new THREE.MeshStandardMaterial({
            color: '#ffffff',
            flatShading: true,
            transparent: true,
            opacity: BASE_OPACITY,
            emissive: '#ffffff',
            emissiveIntensity: 0.25,
          }),
      ),
    [clouds],
  );

  useEffect(
    () => () => {
      clouds.forEach((c) => c.geometry.dispose());
      materials.forEach((m) => m.dispose());
    },
    [clouds, materials],
  );

  /** Position + fade of one cloud (shared by the initial placement and the per-frame update). */
  const place = (i: number) => {
    const c = clouds[i];
    const mesh = meshes.current[i];
    if (!mesh) return;
    mesh.position.set(
      worldBox.cx + c.u * WIND_X + c.v * SIDE_X,
      c.y,
      worldBox.cz + c.u * WIND_Z + c.v * SIDE_Z,
    );
    const t = (c.u + limit) / (2 * limit); // 0..1 along the travel
    const fade = smoothstep01(Math.min(t, 1 - t) / FADE_FRAC);
    const mat = materials[i];
    mat.opacity = BASE_OPACITY * fade * veil.current;
    mesh.visible = mat.opacity > 0.003;
  };

  useLayoutEffect(() => {
    clouds.forEach((_, i) => place(i));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clouds, materials]);

  useFrame((_, rawDt) => {
    const n = nightFactor.current;
    const move = sceneDt.current * motionScale.current;
    const focused = useWorldStore.getState().selectedId !== null;
    veil.current = THREE.MathUtils.damp(veil.current, focused ? FOCUS_VEIL : 1, 5, Math.min(rawDt, 0.1));
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      materials[i].color.copy(CLOUD_DAY).lerp(CLOUD_NIGHT, n);
      if (move > 0) {
        c.u += c.speed * move;
        if (c.u > limit) c.u -= 2 * limit; // wrap (invisible: opacity is 0 at both edges)
      }
      place(i);
    }
  });

  return (
    <>
      {clouds.map((c, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshes.current[i] = el;
          }}
          geometry={c.geometry}
          material={materials[i]}
          scale={c.scale}
          raycast={() => null}
        />
      ))}
    </>
  );
}
