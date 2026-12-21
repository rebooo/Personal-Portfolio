import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { useWorldStore } from '../../state/useWorldStore';
import { interaction } from './motion';

// Pixel budgets limit large monitors independently of DPR. Keep the DOM at native resolution.
export const tiers = [
  { name: 'minimal', dpr: 0.75, pixels: 320_000, shadow: 0, shadowHz: 0, cell: 1.85 },
  { name: 'low', dpr: 1, pixels: 540_000, shadow: 0, shadowHz: 0, cell: 1.25 },
  { name: 'mobile', dpr: 1.25, pixels: 800_000, shadow: 1024, shadowHz: 8, cell: 1.1 },
  { name: 'balanced', dpr: 1.25, pixels: 1_500_000, shadow: 1536, shadowHz: 15, cell: 0.95 },
  { name: 'high', dpr: 1.75, pixels: 4_000_000, shadow: 4096, shadowHz: 30, cell: 0.8 },
] as const;

export type Graphics = 'software' | 'integrated' | 'default';

export function deviceTier(graphics: Graphics) {
  if (graphics === 'software') return 0;
  const cores = navigator.hardwareConcurrency || 6;
  const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  if (cores <= 4 || ram <= 2) return 1;
  if (touch || ram <= 4) return 2;
  return cores >= 12 && graphics !== 'integrated' ? 4 : 3;
}

export function resolution(level: number, width: number, height: number) {
  const tier = tiers[level];
  return Math.min(window.devicePixelRatio || 1, tier.dpr, Math.sqrt(tier.pixels / Math.max(1, width * height)));
}

const Quality = createContext(4);
const Ceiling = createContext(4);
export const useCeiling = () => useContext(Ceiling);
export const useQuality = () => useContext(Quality);

/**
 * Drive the whole Fiber tree, including simulation and controls, only on frames we will draw.
 * Fiber's manual advance uses seconds. The clock excludes time asleep or in another tab.
 */
export function FrameDriver({ ceiling, children }: { ceiling: number; children: ReactNode }) {
  const [level, setLevel] = useState(ceiling);
  const advance = useThree(s => s.advance);
  const gl = useThree(s => s.gl);
  const size = useThree(s => s.size);
  const setDpr = useThree(s => s.setDpr);
  const clock = useThree(s => s.clock);
  const dpr = useThree(s => s.viewport.dpr);

  useLayoutEffect(() => {
    gl.domElement.dataset.quality = tiers[level].name;
    const target = resolution(level, size.width, size.height);
    if (target !== dpr) setDpr(target);
  }, [level, size, setDpr, gl, dpr]);

  useLayoutEffect(() => {
    let raf = 0, timer = 0, last = 0, awakeUntil = 0;
    let elapsed = clock.elapsedTime;
    let samples = 0, cost = 0, slow = 0, fast = 0;
    let wasActive = false;
    let quality = ceiling;
    let settleUntil = performance.now() + 1800;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    function resetSamples() {
      samples = cost = slow = fast = 0;
    }
    function measure(dt: number, now: number) {
      if (now < settleUntil || dt <= 0) return;
      // Bound one-off GC stalls. Drop quickly under sustained load, recover cautiously.
      cost += Math.min(80, dt);
      samples++;
      if (cost < 650) return;
      const avg = cost / samples;
      slow = avg > 18 ? slow + 1 : 0;
      fast = avg < 17 ? fast + 1 : 0;
      samples = cost = 0;
      const next = slow >= 2 ? Math.max(0, quality - 1) : fast >= 12 ? Math.min(ceiling, quality + 1) : quality;
      if (next === quality) return;
      quality = next;
      setLevel(next);
      resetSamples();
      settleUntil = now + 1200;
    }
    function tick(now: number) {
      raf = 0;
      if (document.hidden) return;
      const { sceneReady, listView } = useWorldStore.getState();
      const active = !sceneReady || interaction.active || now < awakeUntil;
      const dt = last ? now - last : 0;
      last = now;
      if (active && wasActive && sceneReady) measure(dt, now);
      wasActive = active;
      elapsed += dt > 0 ? Math.min(dt, 100) / 1000 : 1 / 60;
      advance(elapsed);
      if (raf) return; // A store change during advance already scheduled the next frame.
      if (active) {
        raf = requestAnimationFrame(tick);
      } else {
        resetSamples();
        if (listView || motion.matches) {
          last = 0;
          return;
        }
        // Slow ambient movement at rest. Leave time for the next display refresh.
        timer = window.setTimeout(() => {
          timer = 0;
          raf = requestAnimationFrame(tick);
        }, quality >= 3 ? 26 : 43);
      }
    }
    function wake() {
      clearTimeout(timer);
      timer = 0;
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = last = 0;
        resetSamples();
        return;
      }
      const { listView } = useWorldStore.getState();
      awakeUntil = performance.now() + (listView ? 350 : motion.matches ? 1500 : 3500);
      if (!raf) raf = requestAnimationFrame(tick);
    }
    const unsubscribe = useWorldStore.subscribe(wake);
    const events = ['pointerdown', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'resize', 'map-zoom', 'map-steered', 'map-loaded'];
    for (const event of events) window.addEventListener(event, wake, { passive: true });
    motion.addEventListener('change', wake);
    document.addEventListener('visibilitychange', wake);
    gl.domElement.addEventListener('webglcontextrestored', wake);
    wake();
    return () => {
      unsubscribe();
      for (const event of events) window.removeEventListener(event, wake);
      motion.removeEventListener('change', wake);
      document.removeEventListener('visibilitychange', wake);
      gl.domElement.removeEventListener('webglcontextrestored', wake);
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [advance, ceiling, clock, gl]);

  return (
    <Ceiling.Provider value={ceiling}>
      <Quality.Provider value={level}>{children}</Quality.Provider>
    </Ceiling.Provider>
  );
}
