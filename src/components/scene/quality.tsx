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

/**
 * Frames closer together than this are skipped once the visitor lets go. It sits between a 120 Hz interval (8.3 ms, so
 * that settles at 60; 144 at 72, 165 at 82) and a 100 Hz one (10 ms, which keeps every frame), clear of timer jitter.
 */
const REST_GAP = 9.2;
/** How long after the last input the view counts as still: long enough for a camera glide to land. */
const STILL_MS = 2000;
/** Empty animation frames that time the display, the longest it can plausibly take, and how long the answer is trusted. */
const PROBE_FRAMES = 5;
const SLOWEST_DISPLAY = 34;
const RECHECK_MS = 60_000;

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
    /**
     * Best interval the display itself offers (33 ms under a phone's Low Power Mode). Only frames that draw nothing can
     * tell, since a slow renderer stretches every other gap. So it is timed before the first draw, behind the loading
     * screen, and again mid-visit only when a slow spell looks like a 30 Hz cap.
     */
    let refresh = Infinity, checkedAt = -Infinity, probe = PROBE_FRAMES, best = Infinity, second = Infinity, average = 0, urgent = false;
    let before = 0, locked = false, patience = 8, raisedAt = -Infinity;

    function setStep(step: number, now: number) {
      load.step = step;
      load.strained = step === SCALES.length - 1;
      gl.domElement.dataset.step = String(step);
      samples = cost = slow = fast = 0;
      settleUntil = now + 900;
    }
    function measure(dt: number, now: number, still: boolean) {
      if (now < settleUntil) return;
      cost += Math.min(120, dt); // Bound one-off stalls.
      samples++;
      if (cost < 500) return;
      average = cost / samples;
      samples = cost = 0;
      // Drawn frames beating the estimate prove the display is faster: a cap has lifted.
      refresh = Math.min(refresh, average);
      slow = average > Math.max(18.5, refresh * 1.12) ? slow + 1 : 0;
      fast = average < Math.max(17.4, refresh * 1.04) ? fast + 1 : 0;
      if (slow >= 2 && !locked) {
        // Before blaming the renderer for what could be a 30 Hz cap, time a few empty frames. They hold the picture
        // still for a moment, so wait until the visitor is not moving the view, but not longer than three seconds.
        if (average < 30 || average > 40 || now - checkedAt < RECHECK_MS) {
          slow = 0;
          shed(now);
        } else if (still || slow >= 6) {
          slow = 0;
          urgent = !still;
          probe = urgent ? 3 : PROBE_FRAMES;
          best = second = Infinity;
        }
      } else if (fast >= patience && load.step > 0 && still) {
        // A sharper picture is only swapped in while nothing is moving, so the step is not seen.
        raisedAt = now;
        setStep(load.step - 1, now);
      }
    }
    function shed(now: number) {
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
      const { sceneReady, listView } = useWorldStore.getState();
      const awake = !sceneReady || interaction.active || now < awakeUntil;
      if (!awake && (listView || motion.matches)) {
        prev = last = samples = cost = 0;
        return;
      }
      raf = requestAnimationFrame(tick);
      const gap = prev ? now - prev : 0;
      prev = now;
      const still = !interaction.active && now - Math.max(lastInput, interaction.lastEnd) > STILL_MS;
      // A check begun at rest gives way the moment the visitor touches the view.
      if (probe > 0 && sceneReady && !still && !urgent) probe = 0;
      if (probe > 0) {
        // The second shortest gap counts: one alone may be a late frame catching up.
        if (gap > 0 && gap < best) [best, second] = [gap, best];
        else if (gap > 0) second = Math.min(second, gap);
        if (gap === 0 || --probe > 0) return;
        last = 0; // The held moment is not animation time.
        if (sceneReady) {
          refresh = Math.min(second, SLOWEST_DISPLAY);
          checkedAt = now;
          if (average > Math.max(18.5, refresh * 1.12)) shed(now);
        } else if (second < 25) {
          refresh = second;
          checkedAt = now;
        } else {
          // Capped at 30 Hz, or only busy building the world. Assume 60: a real cap is found by the check mid-visit.
          refresh = 1000 / 60;
        }
        return;
      }
      const dt = last ? now - last : 0;
      if (!awake && dt > 0 && dt < REST_GAP) return;
      last = now;
      if (!sceneReady || settleUntil === Infinity) settleUntil = now + 2500;
      if (dt > 0) measure(dt, now, still);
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
        checkedAt = -Infinity; // The display may be capped, or freed, by the time the visitor returns.
        locked = false;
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
