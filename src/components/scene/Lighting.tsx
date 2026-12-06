import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { worldBox } from '../../data/loadChunks';

const TRANSITION_S = 1.2;

const C = (hex: string) => new THREE.Color(hex);
const DAY = {
  sun: C('#fff0d6'),
  sunI: 2.4,
  amb: C('#ffffff'),
  ambI: 0.5,
  sky: C('#cfe8ff'),
  ground: C('#5a4a3a'),
  hemiI: 0.55,
  bg: C('#2f5f66'),
};
const NIGHT = {
  sun: C('#8fa6ff'),
  sunI: 1.0,
  amb: C('#9fb4ff'),
  ambI: 0.34,
  sky: C('#41609e'),
  ground: C('#1d2540'),
  hemiI: 0.7,
  bg: C('#142236'),
};

const smooth = (t: number) => t * t * (3 - 2 * t);

export function Lighting() {
  const reduced = useReducedMotion();
  const scene = useThree((s) => s.scene);
  const sun = useRef<THREE.DirectionalLight>(null);
  const amb = useRef<THREE.AmbientLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const progress = useRef(0);

  const radius = Math.hypot(worldBox.width, worldBox.depth) / 2 + 6;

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
    l.shadow.camera.far = 120;
    l.shadow.camera.updateProjectionMatrix();
    return () => {
      scene.remove(l.target);
    };
  }, [scene, radius]);

  useFrame((state, dt) => {
    const goal = useWorldStore.getState().isNight ? 1 : 0;
    const step = Math.min(dt, 0.1) / TRANSITION_S;
    progress.current = reduced
      ? goal
      : progress.current + Math.sign(goal - progress.current) * Math.min(step, Math.abs(goal - progress.current));
    const e = smooth(progress.current);
    nightFactor.current = e;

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
    if (!(state.scene.background instanceof THREE.Color)) state.scene.background = new THREE.Color();
    state.scene.background.copy(DAY.bg).lerp(NIGHT.bg, e);
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#cfe8ff', '#5a4a3a', DAY.hemiI]} />
      <ambientLight ref={amb} intensity={DAY.ambI} />
      <directionalLight
        ref={sun}
        position={[worldBox.cx - 12, 28, worldBox.cz + 16]}
        intensity={DAY.sunI}
        color="#fff0d6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={2}
      />
    </>
  );
}
