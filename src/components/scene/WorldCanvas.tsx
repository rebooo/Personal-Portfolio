import { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { chunks } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { CameraRig } from './CameraRig';
import { ChunkTile } from './ChunkTile';
import { Birds } from './Birds';
import { Bridges } from './Bridges';
import { Clouds } from './Clouds';
import { AmbientMotes } from './AmbientMotes';
import { Debris } from './Debris';
import { DevProbe } from './DevProbe';
import { MapPins } from './MapPins';
import { Lighting } from './Lighting';
import { useMotionDriver } from './motion';
import { PostBalloon } from './PostBalloon';
import { Sky } from './Sky';

/** Mounted inside the Canvas: drives the shared idle-motion clocks. */
function MotionDriver() {
  useMotionDriver();
  return null;
}

export default function WorldCanvas() {
  const select = useWorldStore((s) => s.select);
  const setSceneReady = useWorldStore((s) => s.setSceneReady);

  // Load-in order: closest to the origin first.
  const order = useMemo(() => {
    const sorted = [...chunks].sort(
      (a, b) => Math.hypot(a.grid[0], a.grid[1]) - Math.hypot(b.grid[0], b.grid[1]),
    );
    return new Map(sorted.map((c, i) => [c.id, i]));
  }, []);

  return (
    <Canvas
      // 'percentage' = PCFShadowMap (PCFSoftShadowMap was removed in recent three.js)
      flat
      shadows="percentage"
      dpr={[1, 1.75]}
      // stencil: the owner's see-through outline (features/Resident.tsx) masks itself out of his body.
      gl={{ antialias: true, stencil: true, toneMapping: THREE.LinearToneMapping }}
      onCreated={() => requestAnimationFrame(() => setSceneReady(true))}
      onPointerMissed={() => select(null)}
      aria-label="Interactive 3D map of portfolio islands"
    >
      {import.meta.env.DEV && <DevProbe />}
      <MotionDriver />
      <Lighting />
      <Sky />
      <CameraRig />
      {chunks.map((c) => (
        <ChunkTile key={c.id} chunk={c} index={order.get(c.id) ?? 0} />
      ))}
      <MapPins />
      <Bridges />
      <Clouds />
      <PostBalloon />
      <Birds />
      <AmbientMotes />
      <Debris />
    </Canvas>
  );
}
