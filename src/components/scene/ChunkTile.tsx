import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Chunk } from '../../types/chunk';
import { CHUNK_SIZE, gridToWorld } from '../../data/loadChunks';
import { categoryStyle } from '../../data/categories';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ErrorBoundary } from '../ErrorBoundary';
import { BiomeGeometry } from './BiomeGeometry';
import { GlbChunk } from './GlbChunk';
import { generateChunk } from './biomes';

const RISE_MS = 600;
const STAGGER_MS = 110;
const HIT_BOTTOM = -1.6;
const OUTLINE_DAY = new THREE.Color('#111111');
const OUTLINE_NIGHT = new THREE.Color('#e6efff');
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

  const position = useMemo(() => gridToWorld(chunk.grid), [chunk.grid]);
  const topY = useMemo(() => (chunk.model ? 3 : generateChunk(chunk).topY + 0.15), [chunk]);
  const boxHeight = topY - HIT_BOTTOM;
  const boxCenterY = (topY + HIT_BOTTOM) / 2;

  const outlineGeo = useMemo(
    () => new THREE.EdgesGeometry(new THREE.BoxGeometry(CHUNK_SIZE + 0.06, boxHeight, CHUNK_SIZE + 0.06)),
    [boxHeight],
  );

  useEffect(
    () => () => {
      outlineGeo.dispose();
    },
    [outlineGeo],
  );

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

    if (reduced) {
      rise.visible = true;
      rise.position.y = 0;
    } else {
      if (startTime.current === null) startTime.current = state.clock.elapsedTime;
      const elapsed = (state.clock.elapsedTime - startTime.current) * 1000 - index * STAGGER_MS;
      rise.visible = elapsed >= 0;
      const p = Math.min(1, Math.max(0, elapsed / RISE_MS));
      rise.position.y = -0.5 * (1 - easeOutCubic(p));
    }

    const target = active ? 0.15 : 0;
    liftY.current = reduced ? target : THREE.MathUtils.damp(liftY.current, target, 20, dt);
    lift.position.y = liftY.current;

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

  return (
    <group position={position}>
      <group ref={riseRef}>
        {/* Visual + outline ride the hover lift; the hit box stays put so it never jitters. */}
        <group ref={liftRef}>
          {visual}
          <lineSegments geometry={outlineGeo} position={[0, boxCenterY, 0]} visible={active}>
            <lineBasicMaterial ref={outlineMat} color="#111111" transparent opacity={0.85} />
          </lineSegments>
        </group>

        {/* Invisible hit box: the ONLY thing that receives pointer events (never the instanced meshes). */}
        <mesh
          position={[0, boxCenterY, 0]}
          onPointerOver={(e) => {
            e.stopPropagation();
            useWorldStore.getState().hover(chunk.id);
            document.body.style.cursor = 'pointer';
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
          <boxGeometry args={[CHUNK_SIZE, boxHeight, CHUNK_SIZE]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>

        {hovered && !selected && (
          <Html position={[0, topY + 0.7, 0]} center zIndexRange={[10, 0]} pointerEvents="none">
            <div className="pointer-events-none flex select-none flex-col items-center gap-1 whitespace-nowrap rounded-xl border border-white/15 bg-slate-950/80 px-3 py-1.5 text-slate-50 shadow-xl backdrop-blur-md">
              <span className="font-pixel text-[9px] uppercase tracking-wider text-slate-300">{style.label}</span>
              <span className="text-sm font-semibold leading-none">{chunk.title}</span>
            </div>
          </Html>
        )}
      </group>
    </group>
  );
}
