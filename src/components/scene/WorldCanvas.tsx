import { Children, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { chunks } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { advanceArrival } from '../ui/arrival';
import { breathe } from './breathe';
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
import { CloudKoi } from './CloudKoi';
import { useWind } from './features/Weatherwork';
import { FigureBatches } from './FigureBatches';
import type { Graphics } from './graphics';
import { HIGH, deviceTier, FrameDriver, load, resolution, useQuality } from './quality';
import { fewerShadowSamples } from './shadows';
import { useWarmUp } from './warmup';

function Particles() {
  const level = useQuality();
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (group.current) group.current.visible = !load.strained;
  });
  if (level === 0) return null;
  return (
    <group ref={group}>
      <Petals />
      <AmbientMotes />
      <Debris />
    </group>
  );
}

/** Mounted inside the Canvas: drives the shared idle-motion clocks. */
function MotionDriver() {
  useMotionDriver();
  useWind();
  return null;
}

/** Lifts the curtain once everything is mounted, its shaders are linked, and a few smooth frames (or enough of any kind) are drawn. */
function Curtain({ mounted }: { mounted: boolean }) {
  const warm = useWarmUp(mounted);
  const count = useRef({ smooth: 0, all: 0, start: 0 });
  useFrame((_, dt) => {
    if (!warm.current) return;
    const c = count.current;
    if (c.all > 40) return;
    if (c.all++ === 0) c.start = performance.now();
    c.smooth = dt < 0.05 ? c.smooth + 1 : 0;
    if (c.smooth >= 4 || c.all === 40 || performance.now() - c.start >= 1200) {
      c.all = 99;
      useWorldStore.getState().setSceneReady(true);
    }
  });
  return null;
}

/** Mounts its children one per task, in order, behind the loader. Nothing is drawn until the last one is in. */
function Stages({ children }: { children: ReactNode }) {
  const parts = useMemo(() => Children.toArray(children), [children]);
  const [shown, setShown] = useState(1);
  const mounted = shown >= parts.length;
  useEffect(() => {
    if (mounted) return;
    let live = true;
    breathe().then(() => {
      if (live) setShown(shown + 1);
    });
    return () => {
      live = false;
    };
  }, [shown, mounted]);
  return (
    <>
      <Curtain mounted={mounted} />
      {parts.slice(0, shown)}
    </>
  );
}

/** Memoised: the page around it renders again as the curtain opens, and Fiber would follow with the whole scene. */
export default memo(function WorldCanvas({ graphics }: { graphics: Graphics }) {
  const tier = useMemo(() => {
    const level = deviceTier(graphics);
    if (level < HIGH) fewerShadowSamples();
    return level;
  }, [graphics]);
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
      shadows={tier > 0 ? 'percentage' : false}
      frameloop="never"
      dpr={resolution(tier, window.innerWidth, window.innerHeight)}
      // stencil: the owner's see-through outline (features/Resident.tsx) masks itself out of his body.
      // Phones resolve multisampling inside the tile, so smooth edges cost them little. Only software rendering skips it.
      gl={{ antialias: tier > 0, stencil: true, toneMapping: THREE.LinearToneMapping }}
      onCreated={({ gl }) => {
        // Asking a driver for its shader log stops the page until it answers.
        gl.debug.checkShaderErrors = import.meta.env.DEV;
        advanceArrival(80);
      }}
      onPointerMissed={() => select(null)}
      aria-label="Interactive 3D map of portfolio islands"
    >
      <FrameDriver tier={tier}>
        <FigureBatches>
          {import.meta.env.DEV && <DevProbe />}
          <MotionDriver />
          <Stages>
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
            {tier >= 2 && <CloudKoi />}
            <Particles />
            <SkyLanterns />
            <Birds />
          </Stages>
        </FigureBatches>
      </FrameDriver>
    </Canvas>
  );
});
