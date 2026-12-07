import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getReducedMotion, useReducedMotion } from '../../hooks/useReducedMotion';

/**
 * Central idle-motion state, shared by every animated scene element (module-level so nothing re-renders).
 *
 *  - `motionScale.current`: 1 normally, eases to 0 under `prefers-reduced-motion` (and back).
 *    Idle animations multiply their AMPLITUDE by it, so they settle into a clean rest pose.
 *  - `sceneTime.current`: idle clock in seconds, advanced by `dt * motionScale` – it slows down and
 *    freezes together with the motion, and never jumps (dt is clamped) after a hidden tab returns.
 *  - `sceneDt.current`: the clamped (unscaled) frame delta of the current frame.
 */
export const motionScale = { current: getReducedMotion() ? 0 : 1 };
export const sceneTime = { current: 0 };
export const sceneDt = { current: 0.016 };

/**
 * Live vertical offset of every chunk tile (load-in rise + bob + hover lift), written by `ChunkTile` each frame and
 * read by `Bridges`, so the rope bridges flex with the islands they connect. `ready` is false until the tile has
 * risen in.
 */
export const chunkOffsets = new Map<string, { y: number; ready: boolean }>();

/** How many upcoming positions of the character are published (see `residentPose.future`). */
export const FUTURE_SAMPLES = 4;

/**
 * Live pose of the owner's character (written by `Resident` every frame, read by the follow camera). Coordinates are
 * island-local (add the chunk's layout origin); they leave out the island bob and hover lift so the camera stays calm.
 * `yaw` is the heading (0 = +z), `walk` the 0..1 walk blend. `ready` is false until the character has been placed.
 */
export const residentPose = {
  chunkId: '',
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  walk: 0,
  ready: false,
  /** Upcoming feet positions along his current walk (x, y, z triples, nearest first; `futureCount` are valid). */
  future: new Float32Array(FUTURE_SAMPLES * 3),
  futureCount: 0,
};

/** Longest frame delta we ever simulate (tab switches / long GC pauses). */
export const MAX_DT = 0.1;

/**
 * Pointer interaction state of the camera controls (written by CameraRig, read by tiles & auto-rotate).
 * `lastEnd` is a `performance.now()` timestamp.
 */
export const interaction = { active: false, lastEnd: -Infinity };

/** Drives the three module-level clocks above. Mount once, inside the Canvas. */
export function useMotionDriver() {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  // Priority -100: runs before every other subscriber, so all of them see this frame's values.
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, MAX_DT);
    sceneDt.current = dt;
    const goal = reducedRef.current ? 0 : 1;
    let s = THREE.MathUtils.damp(motionScale.current, goal, 5, dt); // ≈ 0.6 s to settle
    if (Math.abs(goal - s) < 0.002) s = goal;
    motionScale.current = s;
    sceneTime.current += dt * s;
  }, -100);
}

export const smoothstep01 = (t: number) => {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
};
