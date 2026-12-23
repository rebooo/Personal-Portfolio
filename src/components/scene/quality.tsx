import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { useWorldStore } from '../../state/useWorldStore';
import type { Graphics } from './graphics';
import { interaction } from './motion';

/**
 * What a class of device draws. Chosen once at startup, because materials, lights and meshes depend on it and swapping
 * those mid-visit recompiles every shader. Load is shed at runtime through `load` instead.
 *   dpr / pixels: sharpest canvas allowed; floor: DPR it may fall to under load
 *   shadow / shadowHz: width of the sun's map and how often it is redrawn; cell: size of a cloud block
 */
export const tiers = [
  { name: 'minimal', dpr: 1, pixels: 320_000, floor: 0.75, shadow: 0, shadowHz: 0, cell: 1.6 },
  { name: 'low', dpr: 1.5, pixels: 900_000, floor: 1, shadow: 1024, shadowHz: 20, cell: 0.95 },
  { name: 'mobile', dpr: 2, pixels: 1_600_000, floor: 1.1, shadow: 2048, shadowHz: 30, cell: 0.8 },
  { name: 'balanced', dpr: 1.5, pixels: 2_100_000, floor: 0.8, shadow: 2048, shadowHz: 30, cell: 0.8 },
  { name: 'high', dpr: 1.75, pixels: 4_000_000, floor: 0.8, shadow: 4096, shadowHz: 60, cell: 0.8 },
] as const;

/** Tier from which the scene keeps its physically lit materials and real lamps. Below it both are baked. */
export const HIGH = 4;

export function deviceTier(graphics: Graphics) {
  if (graphics === 'software') return 0;
  const cores = navigator.hardwareConcurrency || 6;
  const ram = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (matchMedia('(pointer: coarse)').matches) {
    // Safari hides memory and reports at most four cores on every iPhone, so neither says anything about an Apple device.
    if (ram === undefined && graphics !== 'weak') return 2;
    return graphics === 'weak' || cores <= 4 || (ram ?? 8) <= 2 ? 1 : 2;
  }
  if (graphics === 'strong' && cores >= 8) return HIGH;
  if (cores <= 4 || (ram ?? 8) <= 2) return 1;
  return cores >= 12 && graphics !== 'integrated' ? HIGH : 3;
}

export function resolution(level: number, width: number, height: number) {
  const tier = tiers[level];
  return Math.min(window.devicePixelRatio || 1, tier.dpr, Math.sqrt(tier.pixels / Math.max(1, width * height)));
}

/** Resolution at each step of shedding load. The last step also thins the extras (particles, shadow rate, cloud blocks). */
const SCALES = [1, 0.86, 0.73, 0.6];
/** Live load shedding, read inside frame loops. Nothing here re-renders React or recompiles a shader. */
export const load = { step: 0, strained: false };

const Quality = createContext(HIGH);
export const useQuality = () => useContext(Quality);

/** Frames closer together than this are skipped once the visitor lets go (120 Hz and up settle at 60). */
const REST_GAP = 10.5;
/** After this long without input the drifting scene runs at 30, evenly paced. */
const CALM_MS = 20_000;
const CALM_GAP = 30;

/**
 * Drive the whole Fiber tree, including simulation and controls, only on frames we will draw.
 * Fiber's manual advance uses seconds. The clock excludes time asleep or in another tab.
 */
export function FrameDriver({ tier, children }: { tier: number; children: ReactNode }) {
  const get = useThree(s => s.get);
  const gl = useThree(s => s.gl);

  useLayoutEffect(() => {
    const { clock, advance } = get();
    gl.domElement.dataset.quality = tiers[tier].name;
    let raf = 0, prev = 0, last = 0, awakeUntil = 0, lastInput = 0;
    let elapsed = clock.elapsedTime;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');

    // ── Load shedding ──────────────────────────────────────────────────────────────────────────────────────
    let samples = 0, cost = 0, slow = 0, fast = 0;
    let settleUntil = Infinity;
    /** Best interval the display itself offers (33 ms under a phone's Low Power Mode), and the empty frames left to time it. */
    let refresh = 0, timedAt = 0, probe = 0, average = 0;
    let before = 0, locked = false, patience = 8, raisedAt = -Infinity;

    function setStep(step: number, now: number) {
      load.step = step;
      load.strained = step === SCALES.length - 1;
      gl.domElement.dataset.step = String(step);
      samples = cost = slow = fast = 0;
      settleUntil = now + 900;
    }
    function measure(dt: number, now: number) {
      if (now < settleUntil) return;
      cost += Math.min(120, dt); // Bound one-off stalls.
      samples++;
      if (cost < 500) return;
      average = cost / samples;
      samples = cost = 0;
      if (now - timedAt > 300_000) refresh = 0;
      slow = average > Math.max(18.5, refresh * 1.12) ? slow + 1 : 0;
      fast = average < 17.4 ? fast + 1 : 0;
      if (slow >= 2 && !locked) {
        // Before blaming the renderer, time a few empty frames: a capped display is not a slow scene.
        slow = 0;
        probe = 5;
        refresh = Infinity;
      } else if (fast >= patience && load.step > 0) {
        raisedAt = now;
        setStep(load.step - 1, now);
      }
    }
    function judge(now: number) {
      timedAt = now;
      if (average <= Math.max(18.5, refresh * 1.12)) return;
      if (now - raisedAt < 10_000) patience = Math.min(120, patience * 2.5);
      if (load.step === 0) before = average;
      if (load.step < SCALES.length - 1) setStep(load.step + 1, now);
      else if (average > before * 0.9) {
        // Fewer pixels changed nothing, so pixels were never the problem. Give the picture back.
        locked = true;
        setStep(1, now);
      }
    }

    // ── Frames ─────────────────────────────────────────────────────────────────────────────────────────────
    function tick(now: number) {
      raf = 0;
      if (document.hidden) return;
      const { sceneReady, listView, selectedId } = useWorldStore.getState();
      const awake = !sceneReady || interaction.active || now < awakeUntil;
      if (!awake && (listView || motion.matches)) {
        prev = last = samples = cost = 0;
        return;
      }
      raf = requestAnimationFrame(tick);
      const gap = prev ? now - prev : 0;
      prev = now;
      if (probe > 0) {
        if (gap > 0) refresh = Math.min(refresh, gap);
        if (--probe === 0) judge(now);
        return;
      }
      const dt = last ? now - last : 0;
      // Not while quality is reduced: only full-rate frames can show there is room to restore it.
      const calm = !awake && !selectedId && load.step === 0 && now - lastInput > CALM_MS;
      if (dt > 0 && dt < (awake ? 0 : calm ? CALM_GAP : REST_GAP)) return;
      last = now;
      if (!sceneReady || settleUntil === Infinity) settleUntil = now + 2500;
      if (dt > 0 && !calm) measure(dt, now);
      elapsed += dt > 0 ? Math.min(dt, 100) / 1000 : 1 / 60;

      // Resizing clears the canvas, so do it in the frame that redraws it.
      const { size, viewport, setDpr } = get();
      const full = resolution(tier, size.width, size.height);
      const dpr = Math.max(full * SCALES[load.step], Math.min(full, tiers[tier].floor));
      if (Math.abs(viewport.dpr - dpr) > 0.001) setDpr(dpr);
      advance(elapsed);
    }
    function wake() {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = prev = last = samples = cost = 0;
        return;
      }
      const { listView } = useWorldStore.getState();
      lastInput = performance.now();
      awakeUntil = lastInput + (listView ? 350 : motion.matches ? 1500 : 3500);
      if (!raf) raf = requestAnimationFrame(tick);
    }
    setStep(0, Infinity);
    const unsubscribe = useWorldStore.subscribe(wake);
    const events = ['pointerdown', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'resize', 'map-zoom', 'map-steered', 'map-loaded'];
    for (const event of events) window.addEventListener(event, wake, { passive: true });
    motion.addEventListener('change', wake);
    document.addEventListener('visibilitychange', wake);
    gl.domElement.addEventListener('webglcontextrestored', wake);
    // Give the browser a paint between canvas creation and the first shader-heavy draw.
    raf = requestAnimationFrame(() => {
      raf = 0;
      wake();
    });
    return () => {
      unsubscribe();
      for (const event of events) window.removeEventListener(event, wake);
      motion.removeEventListener('change', wake);
      document.removeEventListener('visibilitychange', wake);
      gl.domElement.removeEventListener('webglcontextrestored', wake);
      cancelAnimationFrame(raf);
    };
  }, [get, tier, gl]);

  return <Quality.Provider value={tier}>{children}</Quality.Provider>;
}
