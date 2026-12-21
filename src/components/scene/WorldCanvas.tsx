import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { chunks } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { CameraRig } from './CameraRig';
import { ChunkTile } from './ChunkTile';
import { Birds } from './Birds';
import { Bridges } from './Bridges';
import { CloudSea } from './CloudSea';
import { AmbientMotes } from './AmbientMotes';
import { Debris } from './Debris';
import { DevProbe } from './DevProbe';
import { Petals, SkyLanterns } from './Drift';
import { MapPins } from './MapPins';
import { Lighting } from './Lighting';
import { useMotionDriver } from './motion';
import { PostBalloon } from './PostBalloon';
import { Runner } from './Runner';
import { Sky } from './Sky';
import { Whale } from './Whale';

/** Mounted inside the Canvas: drives the shared idle-motion clocks. */
function MotionDriver() {
  useMotionDriver();
  return null;
}

/** Lifts the curtain once the renderer is past its shader compiling: a few smooth frames, or enough of any kind. */
function Curtain() {
  const count = useRef({ smooth: 0, all: 0 });
  useFrame((_, dt) => {
    const c = count.current;
    if (c.all > 40) return;
    c.all++;
    c.smooth = dt < 0.05 ? c.smooth + 1 : 0;
    if (c.smooth >= 4 || c.all === 40) {
      c.all = 99;
      useWorldStore.getState().setSceneReady(true);
    }
  });
  return null;
}

export default function WorldCanvas() {
  const select = useWorldStore((s) => s.select);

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
      onPointerMissed={() => select(null)}
      aria-label="Interactive 3D map of portfolio islands"
    >
      {import.meta.env.DEV && <DevProbe />}
      <MotionDriver />
      <Curtain />
      <Lighting />
      <Sky />
      <CameraRig />
      {chunks.map((c) => (
        <ChunkTile key={c.id} chunk={c} index={order.get(c.id) ?? 0} />
      ))}
      <MapPins />
      <Bridges />
      <CloudSea />
      <PostBalloon />
      <Runner />
      <Whale />
      <Petals />
      <SkyLanterns />
      <Birds />
      <AmbientMotes />
      <Debris />
    </Canvas>
  );
}
