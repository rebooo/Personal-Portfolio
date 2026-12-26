import { createRef, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useWorldStore } from '../../state/useWorldStore';
import { b, Part, useParts } from './features/Figure';
import { allLayouts, type ChunkLayout } from './layout';
import { interaction, motionScale, sceneTime } from './motion';
import { load, useQuality } from './quality';
import { SEA_LEVEL } from './skyLayers';
import { quietSea } from './Whale';

const FLIGHT = 4.4;
const STAGGER = 0.78;
const SPAN = 11;
const cream = 0xfff3d5;

function carp(spot: number) {
  return [
    b([0, 0, 0], [0.46, 0.53, 0.92], cream),
    b([0, 0, 0.53], [0.4, 0.41, 0.25], cream),
    b([0, 0.18, 0.35], [0.42, 0.2, 0.39], spot),
    b([0.04, 0.09, -0.19], [0.41, 0.37, 0.31], spot),
    b([0, 0, -0.58], [0.28, 0.32, 0.27], spot),
    b([0, 0.31, -0.1], [0.06, 0.16, 0.39], cream),
    ...[-1, 1].flatMap(s => [
      b([s * 0.21, 0.04, 0.53], 0.093, 0x2e2541),
      b([s * 0.35, -0.07, 0.02], [0.34, 0.06, 0.23], spot, s * 0.25, 0, s * 0.41),
    ]),
  ];
}

// Pick a stretch of open sea once. The school then follows a fixed world-space course even during an orbit.
function findRun(camera: THREE.Camera, islands: ChunkLayout[], school: THREE.Group) {
  const portrait = camera.projectionMatrix.elements[0] > camera.projectionMatrix.elements[5];
  const ray = new THREE.Raycaster();
  const sea = new THREE.Plane(new THREE.Vector3(0, 1, 0), -SEA_LEVEL);
  const uv = new THREE.Vector2();
  const p = new THREE.Vector3();
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const heading = Math.atan2(right.x, right.z) + (Math.random() < 0.5 ? Math.PI : 0);
  for (let i = 0; i < 16; i++) {
    uv.set((Math.random() - 0.5) * 1.28, portrait ? -0.39 - Math.random() * 0.09 : -0.38 - Math.random() * 0.37);
    ray.setFromCamera(uv, camera);
    if (!ray.ray.intersectPlane(sea, p)) continue;
    const yaw = heading + (Math.random() - 0.5) * 0.7;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    // Project each island centre onto the segment, allowing room for the trailing fish.
    if (islands.some(({ cx, cz, box }) => {
      const x = cx - p.x, z = cz - p.z;
      const d = THREE.MathUtils.clamp(x * dx + z * dz, -SPAN / 2, SPAN / 2);
      return Math.hypot(x - d * dx, z - d * dz) < Math.hypot(box.maxX - cx, box.maxZ - cz) + 1.5;
    })) continue;
    school.position.copy(p);
    school.rotation.y = yaw;
    return true;
  }
  return false;
}

/** Pooled, shadowless parts share the residents' batch. No timers or allocation during a jump. */
export function CloudKoi() {
  const count = useQuality() >= 3 ? 3 : 2;
  const duration = FLIGHT + STAGGER * (count - 1);
  const school = useRef<THREE.Group>(null);
  const leader = useRef<THREE.Group>(null);
  const golden = useRef<THREE.Group>(null);
  const fishRefs = useMemo(() => Array.from({ length: count }, () => ({
    body: createRef<THREE.Group>(), tail: createRef<THREE.Group>(),
  })), [count]);
  const islands = useMemo(allLayouts, []);
  const parts = useParts(() => ({
    red: carp(0xf45133),
    gold: carp(0xffb61f),
    tail: [-1, 1].map(s => b([0, s * 0.14, -0.17], [0.085, 0.19, 0.44], cream, 0, s * 0.57)),
  }));
  const next = useRef(0);
  const start = useRef(-Infinity);

  useFrame(({ camera }) => {
    const g = school.current!;
    const t = sceneTime.current;
    if (!next.current) next.current = t + 19 + Math.random() * 8;
    if (load.strained || motionScale.current < 0.99) {
      g.visible = false;
      start.current = -Infinity;
      return;
    }
    if (t >= next.current && quietSea(t, duration) && !interaction.active && !useWorldStore.getState().selectedId && !useWorldStore.getState().listView) {
      if (findRun(camera, islands, g)) {
        start.current = t;
        next.current = t + duration + 45 + Math.random() * 40;
        golden.current!.visible = Math.random() < 0.2;
        leader.current!.visible = !golden.current!.visible;
      } else next.current = t + 5;
    }
    const age = t - start.current;
    g.visible = age < duration;
    if (!g.visible) return;
    for (let i = 0; i < count; i++) {
      const fish = fishRefs[i].body.current!;
      const u = (age - i * STAGGER) / FLIGHT;
      fish.visible = u > 0 && u < 1;
      if (!fish.visible) continue;
      // Parabolic arc with both ends below even the deepest hollow. Pitch follows the tangent.
      const height = 7.5 - i * 0.65;
      fish.position.set(i === 0 ? 0 : i === 1 ? 1.1 : -0.85, 4 * height * u * (1 - u) - 3.4, SPAN * (u - 0.5));
      fish.rotation.x = -Math.atan2(4 * height * (1 - 2 * u), SPAN);
      fish.rotation.z = 0.18 * Math.sin(t * 4 + i);
      fishRefs[i].tail.current!.rotation.y = 0.52 * Math.sin(10 * t + i);
    }
  });

  return (
    <group ref={school} name="Cloud koi" visible={false}>
      {fishRefs.map(({ body, tail }, i) => (
        <group ref={body} key={i} scale={1 - i * 0.17}>
          <group ref={i === 0 ? leader : undefined}><Part geometry={parts.red} shadow={false} /></group>
          {i === 0 && <group ref={golden} visible={false}><Part geometry={parts.gold} shadow={false} /></group>}
          <group ref={tail} position={[0, 0, -0.66]}><Part geometry={parts.tail} shadow={false} /></group>
        </group>
      ))}
    </group>
  );
}
