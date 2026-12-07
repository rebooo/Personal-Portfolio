import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Chunk } from '../../types/chunk';
import { categoryStyle } from '../../data/categories';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ErrorBoundary } from '../ErrorBoundary';
import { BiomeGeometry } from './BiomeGeometry';
import { GlbChunk } from './GlbChunk';
import { chunkLayout } from './layout';
import { chunkOffsets, interaction, motionScale, sceneTime, smoothstep01 } from './motion';
import { hashString, mulberry32 } from './voxel';

const RISE_MS = 600;
const STAGGER_MS = 110;
/** The clickable / outlined volume reaches this fraction of the way down the underside (the tapered tip is not clickable). */
const HIT_DEPTH = 0.45;
const OUTLINE_DAY = new THREE.Color('#111111');
const OUTLINE_NIGHT = new THREE.Color('#e6efff');
/** Floating-island bob: ~6 s period, ±0.12, loosely out of sync between neighbours. */
const BOB_AMP = 0.12;
const BOB_OMEGA = (Math.PI * 2) / 6;
const BOB_BLEND_S = 1.6; // fade the bob in after the load-in rise
const TILT_AMP = 0.006; // rad
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

interface Props {
  chunk: Chunk;
  /** Load-in order (0 = closest to origin). */
  index: number;
}

export function ChunkTile({ chunk, index }: Props) {
  const reduced = useReducedMotion();
  const riseRef = useRef<THREE.Group>(null);
  const liftRef = useRef<THREE.Group>(null);
  const outlineMat = useRef<THREE.LineBasicMaterial>(null);
  const startTime = useRef<number | null>(null);
  const liftY = useRef(0);

  const hovered = useWorldStore((s) => s.hoveredId === chunk.id);
  const selected = useWorldStore((s) => s.selectedId === chunk.id);
  const active = hovered || selected;
  // While the camera follows the owner's character on this island, the selection outline would only get in the way.
  const outlined = active && !(selected && chunk.avatar && !chunk.model);

  // Real layout: grid cell + jitter, elevation, and the tight bounds of the island's actual footprint.
  const layout = useMemo(() => chunkLayout(chunk), [chunk]);
  const position = layout.origin;
  const topY = chunk.model ? 3 : layout.data.topY + 0.15;
  const bounds = chunk.model ? { minX: -3.5, maxX: 3.5, minZ: -3.5, maxZ: 3.5 } : layout.data.bounds;
  const HIT_BOTTOM = chunk.model ? -3 : layout.data.bottomY * HIT_DEPTH;
  const boxW = bounds.maxX - bounds.minX;
  const boxD = bounds.maxZ - bounds.minZ;
  const boxCx = (bounds.minX + bounds.maxX) / 2;
  const boxCz = (bounds.minZ + bounds.maxZ) / 2;
  const offset = useMemo(() => ({ y: 0, ready: false }), []);
  // Per-chunk phase from the grid (neighbours differ by ≤ ~0.4 rad) + a slowly wandering phase modulation
  // (period 5–7 s, ±0.18 rad) so the relative phase between neighbours stays bounded (≲ 0.9 rad) forever.
  const bob = useMemo(() => {
    const rng = mulberry32(hashString(chunk.id) ^ 0x9e3779b9);
    return {
      phase: 0.4 * chunk.grid[0] + 0.3 * chunk.grid[1] + (rng() - 0.5) * 0.1,
      modW: (Math.PI * 2) / (5 + rng() * 2),
      modPhase: rng() * Math.PI * 2,
      tiltA: rng() * Math.PI * 2,
      tiltB: rng() * Math.PI * 2,
    };
  }, [chunk.id, chunk.grid]);
  const boxHeight = topY - HIT_BOTTOM;
  const boxCenterY = (topY + HIT_BOTTOM) / 2;

  const outlineGeo = useMemo(
    () => new THREE.EdgesGeometry(new THREE.BoxGeometry(boxW + 0.06, boxHeight, boxD + 0.06)),
    [boxHeight, boxW, boxD],
  );

  useEffect(
    () => () => {
      outlineGeo.dispose();
    },
    [outlineGeo],
  );

  // Publish this tile's live vertical offset for the bridges (see motion.ts).
  useEffect(() => {
    chunkOffsets.set(chunk.id, offset);
    return () => {
      chunkOffsets.delete(chunk.id);
    };
  }, [chunk.id, offset]);

  // Don't leave a pointer cursor behind if this tile unmounts while hovered.
  useEffect(
    () => () => {
      if (useWorldStore.getState().hoveredId === chunk.id) {
        useWorldStore.getState().hover(null);
        document.body.style.cursor = '';
      }
    },
    [chunk.id],
  );

  useFrame((state, dt) => {
    const rise = riseRef.current;
    const lift = liftRef.current;
    if (!rise || !lift) return;

    let riseY = 0;
    let blend = 1; // bob blend-in
    if (reduced) {
      rise.visible = true;
    } else {
      if (startTime.current === null) startTime.current = state.clock.elapsedTime;
      const elapsed = (state.clock.elapsedTime - startTime.current) * 1000 - index * STAGGER_MS;
      rise.visible = elapsed >= 0;
      const p = Math.min(1, Math.max(0, elapsed / RISE_MS));
      riseY = -0.5 * (1 - easeOutCubic(p));
      blend = smoothstep01((elapsed - RISE_MS) / (BOB_BLEND_S * 1000));
    }

    // Continuous bob + a barely-there roll/pitch; both vanish with motion scale (reduced motion).
    const k = blend * motionScale.current;
    const t = sceneTime.current;
    const arg = BOB_OMEGA * t + bob.phase + 0.18 * Math.sin(bob.modW * t + bob.modPhase);
    rise.position.y = riseY + BOB_AMP * k * Math.sin(arg);
    rise.rotation.x = TILT_AMP * k * Math.sin(arg * 0.8 + bob.tiltA);
    rise.rotation.z = TILT_AMP * k * Math.sin(arg * 0.7 + bob.tiltB);

    const target = active ? 0.15 : 0;
    liftY.current = reduced ? target : THREE.MathUtils.damp(liftY.current, target, 20, dt);
    lift.position.y = liftY.current;
    offset.y = rise.position.y + liftY.current;
    offset.ready = rise.visible && riseY > -0.2;

    outlineMat.current?.color.copy(OUTLINE_DAY).lerp(OUTLINE_NIGHT, nightFactor.current);
  });

  const visual = chunk.model ? (
    <ErrorBoundary fallback={<BiomeGeometry chunk={chunk} />}>
      <Suspense fallback={<BiomeGeometry chunk={chunk} />}>
        <GlbChunk url={chunk.model} />
      </Suspense>
    </ErrorBoundary>
  ) : (
    <BiomeGeometry chunk={chunk} />
  );

  const style = categoryStyle(chunk.category);

  /** No hover flicker while the camera is being dragged (the world sweeps under a still cursor). */
  const hoverIn = () => {
    if (interaction.active) return;
    if (useWorldStore.getState().hoveredId === chunk.id) return;
    useWorldStore.getState().hover(chunk.id);
    document.body.style.cursor = 'pointer';
  };

  return (
    <group position={position}>
      <group ref={riseRef}>
        {/* Visual + outline ride the hover lift; the hit box stays put so it never jitters. */}
        <group ref={liftRef}>
          {visual}
          <lineSegments geometry={outlineGeo} position={[boxCx, boxCenterY, boxCz]} visible={outlined}>
            <lineBasicMaterial ref={outlineMat} color="#111111" transparent opacity={0.85} />
          </lineSegments>
        </group>

        {/* Invisible hit box: the ONLY thing that receives pointer events (never the instanced meshes). */}
        <mesh
          position={[boxCx, boxCenterY, boxCz]}
          visible={false}
          onPointerOver={(e) => {
            e.stopPropagation();
            hoverIn();
          }}
          onPointerMove={(e) => {
            // Re-arms hover after a rotate/pan drag ends over this chunk (R3F won't re-fire pointerover).
            e.stopPropagation();
            hoverIn();
          }}
          onPointerOut={() => {
            if (useWorldStore.getState().hoveredId === chunk.id) useWorldStore.getState().hover(null);
            document.body.style.cursor = '';
          }}
          onClick={(e) => {
            e.stopPropagation();
            // A drag/pan that happens to end over a chunk is not a click.
            if (e.delta > 5) return;
            useWorldStore.getState().select(chunk.id);
          }}
        >
          <boxGeometry args={[boxW, boxHeight, boxD]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>

        {hovered && !selected && (
          <Html position={[boxCx, topY + 0.7, boxCz]} center zIndexRange={[10, 0]} pointerEvents="none">
            <div className="pointer-events-none flex select-none flex-col items-center gap-1 whitespace-nowrap border-l-2 border-[#dda16b] bg-[#20322f] px-3 py-1.5 text-[#fff0d2]">
              <span className="font-pixel text-[9px] uppercase tracking-wider text-slate-300">{style.label}</span>
              <span className="text-sm font-semibold leading-none">{chunk.title}</span>
            </div>
          </Html>
        )}
      </group>
    </group>
  );
}
