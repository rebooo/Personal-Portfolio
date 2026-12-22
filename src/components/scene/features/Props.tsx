import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { HIGH, useQuality } from '../quality';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { boxesGeometry } from '../mesher';
import { motionScale, sceneTime } from '../motion';
import type { DecorBox, Feature, Vec3 } from '../voxel';

/** Irregular, gentle flicker: three incommensurate sines, normalised to [-1, 1]. */
export function flicker(t: number) {
  return 0.5 * Math.sin(t * 5.3) + 0.3 * Math.sin(t * 8.7 + 1.3) + 0.2 * Math.sin(t * 13.1 + 2.1);
}

/** The glowing parts that never move, for tiers that fold them into the island instead of drawing each by itself. */
export function stillLamps(features: Feature[]): DecorBox[] {
  const turned = (at: Vec3, yaw: number, boxes: DecorBox[]) =>
    boxes.map((bx): DecorBox => ({
      ...bx,
      p: [at[0] + bx.p[0] * Math.cos(yaw) + bx.p[2] * Math.sin(yaw), at[1] + bx.p[1], at[2] - bx.p[0] * Math.sin(yaw) + bx.p[2] * Math.cos(yaw)],
      rotY: yaw,
    }));
  return features.flatMap((f) =>
    f.kind === 'lantern' ? turned(f.pos, 0, [{ p: [0, 1.1, 0], s: [0.22, 0.26, 0.22], c: 0xffffff }])
    : f.kind === 'furnaceGlow' ? turned(f.pos, f.rotY, FURNACE_BOXES)
    : f.kind === 'anvilGlow' ? turned(f.pos, Math.PI / 4, [{ p: [-0.08, 0.6, 0.02], s: [0.12, 0.05, 0.1], c: 0xffffff }])
    : []);
}

// ── Campfire ──────────────────────────────────────────────────────────────────────────────────────────────────

const FLAMES = [
  { c: '#ff6a1a', s: 0.2, p: [0, 0.14, 0] },
  { c: '#ffb02e', s: 0.15, p: [0.05, 0.22, 0.03] },
  { c: '#ffe08a', s: 0.1, p: [-0.03, 0.3, -0.02] },
] as const;

/** Three flickering flame cubes (ONE instanced mesh) + a warm point light that rises with the night. */
export function CampfireFlames({ pos }: { pos: Vec3 }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const lights = useQuality() === HIGH;
  const light = useRef<THREE.PointLight>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const col = new THREE.Color();
    FLAMES.forEach((f, i) => m.setColorAt(i, col.set(f.c)));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, []);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const t = sceneTime.current;
    const ms = motionScale.current;
    const n = nightFactor.current;
    for (let i = 0; i < FLAMES.length; i++) {
      const f = FLAMES[i];
      const flick = 1 + 0.22 * ms * Math.sin(t * (7 + i * 2.3) + i * 1.7);
      dummy.position.set(f.p[0], f.p[1], f.p[2]);
      dummy.scale.set(f.s, (0.2 + i * 0.03) * flick * (i === 2 ? 0.8 : 1.2), f.s);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    mat.current?.color.setScalar(0.9 + 0.5 * n);
    if (light.current) light.current.intensity = n * (6 + ms * Math.sin(t * 9) * 0.8);
  });

  return (
    <group position={pos}>
      <instancedMesh ref={mesh} args={[undefined, undefined, FLAMES.length]} frustumCulled={false} raycast={() => null}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial ref={mat} toneMapped={false} />
      </instancedMesh>
      {lights && <pointLight ref={light} position={[0, 0.7, 0]} color="#ff9a3c" intensity={0} distance={6} decay={2} />}
    </group>
  );
}

// ── Lantern ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Glowing lamp cube (flickers ±8 %) + warm point light that rises with the night. `pos` = foot of the post. */
export function LanternGlow({ pos }: { pos: Vec3 }) {
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const lights = useQuality() === HIGH;
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const n = nightFactor.current;
    const f = 1 + 0.08 * motionScale.current * flicker(sceneTime.current);
    glow.current?.color.setScalar((0.75 + 0.7 * n) * f);
    if (light.current) light.current.intensity = (0.4 + 6.6 * n) * f;
  });
  if (!lights) return null; // Folded into the island: see `stillLamps`.
  return (
    <group position={pos}>
      <mesh position={[0, 1.1, 0]} scale={[0.22, 0.26, 0.22]} raycast={() => null}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial ref={glow} color="#ffd27a" toneMapped={false} />
      </mesh>
      {lights && <pointLight ref={light} position={[0, 1.1, 0]} color="#ffc46b" intensity={0} distance={6} decay={2} />}
    </group>
  );
}

// ── Brazier flames ───────────────────────────────────────────────────────────────────────────────────────────────

/** Two flickering flame cubes per brazier (ONE instanced mesh for all of a chunk's braziers). */
export function BrazierFlames({ sites }: { sites: Vec3[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const count = sites.length * 2;

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) m.setColorAt(i, col.set(i % 2 ? '#ffd27a' : '#ff7a22'));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [count]);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const t = sceneTime.current;
    const ms = motionScale.current;
    for (let s = 0; s < sites.length; s++) {
      const p = sites[s];
      for (let q = 0; q < 2; q++) {
        const ph = s * 1.9 + q * 2.3;
        const f = 1 + 0.28 * ms * Math.sin(t * (6.5 + q * 2.1) + ph) + 0.1 * ms * Math.sin(t * 11.3 + ph * 2);
        const size = q ? 0.13 : 0.2;
        dummy.position.set(p[0] + (q ? 0.02 : 0), p[1] + (q ? 0.2 : 0.1) * f, p[2] + (q ? -0.015 : 0));
        dummy.scale.set(size, size * 1.5 * f, size);
        dummy.updateMatrix();
        m.setMatrixAt(s * 2 + q, dummy.matrix);
      }
    }
    m.instanceMatrix.needsUpdate = true;
    mat.current?.color.setScalar(0.95 + 0.5 * nightFactor.current);
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]} frustumCulled={false} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial ref={mat} toneMapped={false} />
    </instancedMesh>
  );
}

// ── Anvil ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The hot spot on the anvil face. */
export function AnvilGlow({ pos }: { pos: Vec3 }) {
  const own = useQuality() === HIGH;
  const hot = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => hot.current?.color.setScalar(0.85 + 0.6 * nightFactor.current));
  if (!own) return null;
  return (
    <group position={pos} rotation={[0, Math.PI / 4, 0]}>
      <mesh position={[-0.08, 0.6, 0.02]} scale={[0.12, 0.05, 0.1]} raycast={() => null}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial ref={hot} color="#ff6a1a" toneMapped={false} />
      </mesh>
    </group>
  );
}

// ── Trophy ────────────────────────────────────────────────────────────────────────────────────────────────────

const GOLD = 0xe6b422;
const TROPHY_BOXES: DecorBox[] = [
  { p: [0, 0.25, 0], s: [0.32, 0.1, 0.32], c: 0xffffff },
  { p: [0, 0.4, 0], s: [0.1, 0.2, 0.1], c: 0xffffff },
  { p: [0, 0.65, 0], s: [0.36, 0.3, 0.36], c: 0xffffff },
  { p: [0.24, 0.68, 0], s: [0.1, 0.16, 0.08], c: 0xffffff },
  { p: [-0.24, 0.68, 0], s: [0.1, 0.16, 0.08], c: 0xffffff },
];
const HOVER_PERIOD = 3; // s
const HOVER_AMP = 0.05;
const SPIN = 0.45; // rad/s

/** The gold cup hovers gently above its pedestal and slowly turns about y (rests on it when motion is off). */
export function TrophyCup({ pos }: { pos: Vec3 }) {
  const cup = useRef<THREE.Group>(null);
  const geometry = useMemo(() => boxesGeometry(TROPHY_BOXES)!, []);
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: GOLD,
        metalness: 0.5,
        roughness: 0.4,
        emissive: '#4a3500',
        emissiveIntensity: 0.6,
        flatShading: true,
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
  useFrame(() => {
    const g = cup.current;
    if (!g) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    g.position.y = ms * HOVER_AMP * (1 + Math.sin(t * ((Math.PI * 2) / HOVER_PERIOD)));
    g.rotation.y = t * SPIN;
  });
  return (
    <group position={pos} rotation={[0, Math.PI / 4, 0]}>
      <group ref={cup}>
        <mesh geometry={geometry} material={material} castShadow receiveShadow frustumCulled={false} raycast={() => null} />
      </group>
    </group>
  );
}

// ── Furnace ───────────────────────────────────────────────────────────────────────────────────────────────────

const FURNACE_BOXES: DecorBox[] = [
  { p: [0, 0, 0], s: [0.4, 0.34, 0.08], c: 0xff7a22 }, // glowing back of the opening
  { p: [0, -0.215, 0.12], s: [0.4, 0.05, 0.3], c: 0xffb02e }, // coal bed on the floor
];

/** Flickering emissive furnace mouth (glowing back + coal bed, ONE mesh) + a small warm point light scaled by the night factor. */
export function FurnaceGlow({ pos, rotY }: { pos: Vec3; rotY: number }) {
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const lights = useQuality() === HIGH;
  const light = useRef<THREE.PointLight>(null);
  const geometry = useMemo(() => boxesGeometry(FURNACE_BOXES)!, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    const n = nightFactor.current;
    const f = 1 + 0.16 * motionScale.current * flicker(sceneTime.current * 1.3);
    glow.current?.color.setScalar((0.85 + 0.6 * n) * f);
    if (light.current) light.current.intensity = (0.25 + 4.5 * n) * f;
  });
  if (!lights) return null;
  return (
    <group position={pos} rotation={[0, rotY, 0]}>
      <mesh geometry={geometry} frustumCulled={false} raycast={() => null}>
        <meshBasicMaterial ref={glow} vertexColors toneMapped={false} />
      </mesh>
      {lights && <pointLight ref={light} position={[0, 0.1, 0.5]} color="#ff8a3a" intensity={0} distance={5} decay={2} />}
    </group>
  );
}
