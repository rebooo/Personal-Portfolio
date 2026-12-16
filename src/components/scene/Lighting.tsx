import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { worldBox } from '../../data/loadChunks';
import { sceneExtents } from './layout';

const TRANSITION_S = 1.2;

const C = (hex: string) => new THREE.Color(hex);
const DAY = {
  sun: C('#ffe4b8'),
  sunI: 3.1,
  amb: C('#ffe7ed'),
  ambI: 0.65,
  sky: C('#c6e7ff'),
  ground: C('#b9b4e9'),
  hemiI: 1.38,
};
const NIGHT = {
  sun: C('#b8caff'),
  sunI: 1.65,
  amb: C('#b8afff'),
  ambI: 0.69,
  sky: C('#769bff'),
  ground: C('#8475cb'),
  hemiI: 1.08,
};

const smooth = (t: number) => t * t * (3 - 2 * t);

export function Lighting() {
  const reduced = useReducedMotion();
  const scene = useThree((s) => s.scene);
  const sun = useRef<THREE.DirectionalLight>(null);
  const amb = useRef<THREE.AmbientLight>(null);
  const rim = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const progress = useRef(0);

  const ext = sceneExtents();
  const radius = Math.hypot(worldBox.width, worldBox.depth) / 2 + 6 + (ext.top - ext.bottom) * 0.3;
  // Light sits along a fixed direction at a distance that scales with the world, so any chunk count stays inside the shadow frustum.
  const lightPos = useMemo<[number, number, number]>(() => {
    const dir = new THREE.Vector3(-20, 26, 14).normalize().multiplyScalar(radius + 26);
    return [worldBox.cx + dir.x, dir.y, worldBox.cz + dir.z];
  }, [radius]);

  // The directional light's target must live in the scene graph.
  useLayoutEffect(() => {
    const l = sun.current;
    if (!l) return;
    l.target.position.set(worldBox.cx, 0, worldBox.cz);
    scene.add(l.target);
    l.shadow.camera.left = -radius;
    l.shadow.camera.right = radius;
    l.shadow.camera.top = radius;
    l.shadow.camera.bottom = -radius;
    l.shadow.camera.near = 1;
    l.shadow.camera.far = radius * 2 + 80;
    l.shadow.camera.updateProjectionMatrix();
    return () => {
      scene.remove(l.target);
    };
  }, [scene, radius]);

  useFrame((_, dt) => {
    const goal = useWorldStore.getState().isNight ? 1 : 0;
    const step = Math.min(dt, 0.1) / TRANSITION_S;
    progress.current = reduced
      ? goal
      : progress.current + Math.sign(goal - progress.current) * Math.min(step, Math.abs(goal - progress.current));
    const e = smooth(progress.current);
    nightFactor.current = e;

    if (rim.current) rim.current.intensity = 1.05 - e * 0.36;
    if (sun.current) {
      sun.current.color.copy(DAY.sun).lerp(NIGHT.sun, e);
      sun.current.intensity = THREE.MathUtils.lerp(DAY.sunI, NIGHT.sunI, e);
    }
    if (amb.current) {
      amb.current.color.copy(DAY.amb).lerp(NIGHT.amb, e);
      amb.current.intensity = THREE.MathUtils.lerp(DAY.ambI, NIGHT.ambI, e);
    }
    if (hemi.current) {
      hemi.current.color.copy(DAY.sky).lerp(NIGHT.sky, e);
      hemi.current.groundColor.copy(DAY.ground).lerp(NIGHT.ground, e);
      hemi.current.intensity = THREE.MathUtils.lerp(DAY.hemiI, NIGHT.hemiI, e);
    }
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#c6e7ff', '#b9b4e9', DAY.hemiI]} />
      <directionalLight ref={rim} position={[12, 6, -14]} color="#c8edff" />
      <ambientLight ref={amb} intensity={DAY.ambI} />
      <directionalLight
        ref={sun}
        position={lightPos}
        intensity={DAY.sunI}
        color="#ffe4b8"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={2}
      />
    </>
  );
}
