import { useCallback, useLayoutEffect, useMemo, useRef, type ComponentRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import { CHUNK_GAP, chunks, getChunk, worldBox } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { chunkLayout, sceneExtents, worldYRange } from './layout';
import { MAX_DT, interaction, smoothstep01 } from './motion';

// Initial (true-isometric-ish) viewing direction from the target to the camera.
const DIR = new THREE.Vector3(1, 0.9, 1).normalize();
/** Orthographic camera distance from the target: far enough that the whole cloud field stays between the near and far planes. */
const DIST = 160;
const OFFSET = DIR.clone().multiplyScalar(DIST);
/** Polar angle (from +y) of the initial view ≈ 57.5°; the user may only tilt a few degrees either way. */
const POLAR_MIN = THREE.MathUtils.degToRad(50);
const POLAR_MAX = THREE.MathUtils.degToRad(64);

// Vertical extent of the "world" we want visible, derived from the generated chunks: the tallest surface (props,
// trees, peaks) down to the deepest underside tip, plus room for the bob.
const Y_RANGE = worldYRange();
const Y_TOP = Y_RANGE.top + 0.35;
const Y_BOTTOM = Y_RANGE.bottom - 0.35;
const TARGET_Y = (Y_TOP + Y_BOTTOM) / 2;

const HUD_PAD = 130; // px reserved for HUD / breathing room when fitting vertically
const NARROW = 768;
const GLIDE_LAMBDA = 6.5; // ≈ 700 ms to settle
/** Zoom-out limit relative to the fit zoom: far enough to reveal the sea of clouds around the archipelago. */
export const MIN_FACTOR = 0.32;
const MAX_FACTOR = 4.5; // chunks are bigger and carry fine detail: allow a closer look

/**
 * Fit zoom (px per world unit) of the current viewport, published for the cloud layers: they fade in as
 * `camera.zoom / cameraFit.current` falls from 1 (everything just fits) towards `MIN_FACTOR`.
 */
export const cameraFit = { current: 1 };

const AUTO_ROTATE_SPEED = 0.35; // OrbitControls units (2π/60 rad/s per unit at 60 fps) ≈ 2°/s
const AUTO_RAMP_S = 0.6; // ramp to / from standstill
const AUTO_RESUME_MS = 4000; // idle time after the last user interaction before drifting again

/**
 * The scene's extreme points relative to the orbit target: the convex hull of every chunk's real footprint at its
 * tallest surface and at the rim of its underside, plus its real underside tip points (the tips only hang below the
 * centre, not the rim). Uses the per-chunk world origin / elevation, so jitter and elevations are covered.
 */
const EXTREMES: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (const c of chunks) {
    const l = chunkLayout(c);
    const [ox, oy, oz] = l.origin;
    for (const [hx, hz] of l.data.hull) {
      const rx = ox + hx - worldBox.cx;
      const rz = oz + hz - worldBox.cz;
      out.push([rx, l.topY + 0.35 - TARGET_Y, rz], [rx, oy - 1.3 - TARGET_Y, rz]);
    }
    for (const t of l.data.tips) out.push([ox + t[0] - worldBox.cx, oy + t[1] - 0.35 - TARGET_Y, oz + t[2] - worldBox.cz]);
    out.push([ox - worldBox.cx, l.bottomY - 0.35 - TARGET_Y, oz - worldBox.cz]);
  }
  return out;
})();
const AZIMUTH_STEPS = 72;

/**
 * Zoom (px per world unit) at which the whole archipelago fits with margin for EVERY azimuth (auto-rotate) and
 * every allowed tilt: the exact projected half-extent of the scene's extreme points, measured from the (centred)
 * orbit target, so it follows the data (any chunk count / layout).
 */
function computeFit(w: number, h: number): number {
  let ex = 0;
  let ey = 0;
  for (const polar of [POLAR_MIN, POLAR_MAX]) {
    const sinE = Math.cos(polar); // sine of the elevation above the horizon
    const cosE = Math.sin(polar);
    for (let n = 0; n < AZIMUTH_STEPS; n++) {
      const az = (n / AZIMUTH_STEPS) * Math.PI * 2;
      const fx = -Math.sin(az); // horizontal view direction (camera → target)
      const fz = -Math.cos(az);
      for (const [px, py, pz] of EXTREMES) {
        ex = Math.max(ex, Math.abs(px * fz - pz * fx));
        ey = Math.max(ey, Math.abs((px * fx + pz * fz) * sinE + py * cosE));
      }
    }
  }
  const margin = 1.08;
  const zx = w / (2 * ex * margin);
  const zy = Math.max(100, h - HUD_PAD) / (2 * ey * margin);
  return Math.max(4, Math.min(zx, zy));
}

/** What the camera is framing: the whole world, or one chunk shifted into the free half beside the drawer. */
interface Frame {
  /** World xz of the focus (chunk centre, or the world centre). */
  cx: number;
  cz: number;
  zoom: number;
  /** Screen-right shift of the camera target in px (0 = centred); converted with the live zoom. */
  shiftPx: number;
}

function frameFor(id: string | null, w: number, h: number, fit: number): Frame {
  const chunk = getChunk(id);
  if (!chunk) return { cx: worldBox.cx, cz: worldBox.cz, zoom: fit, shiftPx: 0 };
  const l = chunkLayout(chunk);
  const drawerW = w < NARROW ? 0 : Math.min(w * 0.46, 560);
  const freeW = Math.max(200, w - drawerW);
  // A focused chunk should fill ~60 % of the free area: its visual span is the footprint plus a little breathing room.
  const span = Math.max(l.box.maxX - l.box.minX, l.box.maxZ - l.box.minZ, 5) * 1.7;
  const wanted = Math.min((freeW * 0.6) / span, (Math.max(100, h - HUD_PAD) * 0.62) / span);
  return { cx: l.cx, cz: l.cz, zoom: THREE.MathUtils.clamp(wanted, fit, fit * MAX_FACTOR), shiftPx: drawerW / 2 };
}

/** Where the controls target must be so the frame's focus sits in the free area, for the CURRENT azimuth/zoom. */
function desiredTarget(f: Frame, cam: THREE.Camera, target: THREE.Vector3, zoom: number, out: THREE.Vector2) {
  if (f.shiftPx === 0) return out.set(f.cx, f.cz);
  // Horizontal direction target → camera; screen-right is that direction rotated by -90° about y.
  const dx = cam.position.x - target.x;
  const dz = cam.position.z - target.z;
  const len = Math.hypot(dx, dz) || 1;
  const off = f.shiftPx / zoom;
  return out.set(f.cx + (dz / len) * off, f.cz + (-dx / len) * off);
}

const _goal = new THREE.Vector2();

/** Orthographic iso camera + orbit (azimuth), tightly tilt-clamped, with auto-rotate, focus gliding and pan clamps. */
export function CameraRig() {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const camRef = useRef<THREE.OrthographicCamera>(null);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const defaultCamera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const selectedId = useWorldStore((s) => s.selectedId);

  const frame = useRef<Frame>({ cx: worldBox.cx, cz: worldBox.cz, zoom: 1, shiftPx: 0 });
  const gliding = useRef(false);
  const placedFor = useRef<unknown>(null); // controls instance the initial placement was applied to
  const prevSel = useRef<string | null | undefined>(undefined);
  const prevFit = useRef(0);
  const ramp = useRef(0); // 0..1 auto-rotate ramp

  const fit = useMemo(() => computeFit(size.width, size.height), [size.width, size.height]);

  // Initial props only – later camera changes are imperative so React never fights the controls.
  const initial = useMemo(() => {
    const f = computeFit(size.width || window.innerWidth, size.height || window.innerHeight);
    return {
      position: [worldBox.cx + OFFSET.x, TARGET_Y + OFFSET.y, worldBox.cz + OFFSET.z] as [number, number, number],
      zoom: f,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onStart = useCallback(() => {
    interaction.active = true;
  }, []);
  const onEnd = useCallback(() => {
    interaction.active = false;
    interaction.lastEnd = performance.now();
  }, []);

  /** Move target AND camera by the same delta (keeps the view direction). */
  const moveTo = (cam: THREE.Camera, t: THREE.Vector3, x: number, z: number) => {
    cam.position.x += x - t.x;
    cam.position.z += z - t.z;
    t.x = x;
    t.z = z;
  };

  // Layout: limits, initial placement and window resizes.
  useLayoutEffect(() => {
    const cam = camRef.current;
    const controls = controlsRef.current;
    // Wait until our camera is R3F's default and the controls are bound to it.
    if (!cam || !controls || defaultCamera !== cam || controls.object !== cam || size.width === 0) return;

    cameraFit.current = fit;
    controls.minZoom = fit * MIN_FACTOR;
    controls.maxZoom = fit * MAX_FACTOR;

    const sel = useWorldStore.getState().selectedId;
    frame.current = frameFor(sel, size.width, size.height, fit);

    if (placedFor.current !== controls) {
      placedFor.current = controls;
      controls.target.set(worldBox.cx, TARGET_Y, worldBox.cz);
      cam.position.set(worldBox.cx + OFFSET.x, TARGET_Y + OFFSET.y, worldBox.cz + OFFSET.z);
      cam.zoom = frame.current.zoom;
    } else if (sel) {
      cam.zoom = frame.current.zoom;
    } else {
      // Keep the user's zoom ratio across a resize instead of resetting the view.
      cam.zoom = THREE.MathUtils.clamp(cam.zoom * (fit / (prevFit.current || fit)), controls.minZoom, controls.maxZoom);
    }
    prevFit.current = fit;
    cam.updateProjectionMatrix();
    const g = desiredTarget(frame.current, cam, controls.target, cam.zoom, _goal);
    if (sel) moveTo(cam, controls.target, g.x, g.y);
    cam.lookAt(controls.target);
    controls.update();
  }, [size.width, size.height, fit, defaultCamera]);

  // Layout: selection changes → glide (or snap under reduced motion).
  useLayoutEffect(() => {
    const cam = camRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls || defaultCamera !== cam || controls.object !== cam || size.width === 0) return;

    const previous = prevSel.current;
    prevSel.current = selectedId;
    frame.current = frameFor(selectedId, size.width, size.height, fit);
    controls.enablePan = selectedId === null; // while a chunk is framed, panning would fight the tracking

    if (previous === undefined) return; // initial placement is handled above
    if (previous === selectedId) return;

    if (reducedRef.current) {
      gliding.current = false;
      controls.enabled = true;
      cam.zoom = frame.current.zoom;
      cam.updateProjectionMatrix();
      const g = desiredTarget(frame.current, cam, controls.target, cam.zoom, _goal);
      moveTo(cam, controls.target, g.x, g.y);
    } else {
      gliding.current = true;
      controls.enabled = false; // no user input while gliding
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, defaultCamera]);

  useFrame((_, rawDt) => {
    const cam = camRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls || defaultCamera !== cam || controls.object !== cam) return;
    const dt = Math.min(rawDt, MAX_DT);
    const t = controls.target;
    const f = frame.current;
    const store = useWorldStore.getState();

    if (interaction.active && store.hoveredId !== null) {
      // A drag began over a chunk: drop its hover state (wheel zoom ends within the same event, so it never gets here).
      store.hover(null);
      document.body.style.cursor = '';
    }

    if (gliding.current) {
      cam.zoom = THREE.MathUtils.damp(cam.zoom, f.zoom, GLIDE_LAMBDA, dt);
      cam.updateProjectionMatrix();
      // The goal depends on the live zoom (shift in px → world units), so it is recomputed every frame.
      const g = desiredTarget(f, cam, t, cam.zoom, _goal);
      moveTo(cam, t, THREE.MathUtils.damp(t.x, g.x, GLIDE_LAMBDA, dt), THREE.MathUtils.damp(t.z, g.y, GLIDE_LAMBDA, dt));
      if (Math.abs(t.x - g.x) < 0.004 && Math.abs(t.z - g.y) < 0.004 && Math.abs(cam.zoom - f.zoom) < f.zoom * 0.002) {
        cam.zoom = f.zoom;
        cam.updateProjectionMatrix();
        desiredTarget(f, cam, t, cam.zoom, _goal);
        moveTo(cam, t, _goal.x, _goal.y);
        gliding.current = false;
        controls.enabled = true;
      }
    } else if (store.selectedId !== null) {
      // Selected chunk: keep it framed in the free area while the user orbits / zooms (rotation pivots on the chunk).
      const g = desiredTarget(f, cam, t, cam.zoom, _goal);
      moveTo(cam, t, g.x, g.y);
    } else {
      // Free view: keep the target inside the world box (+ a small margin) at a fixed height.
      // Wider pan range the further out we are, so the cloud sea can be explored.
      const out = Math.max(0, fit / cam.zoom - 1);
      const m = CHUNK_GAP + 60 / cam.zoom + out * sceneExtents().radius * 0.55;
      const cx = THREE.MathUtils.clamp(t.x, worldBox.minX - m, worldBox.maxX + m);
      const cz = THREE.MathUtils.clamp(t.z, worldBox.minZ - m, worldBox.maxZ + m);
      cam.position.x += cx - t.x;
      cam.position.z += cz - t.z;
      cam.position.y += TARGET_Y - t.y;
      t.set(cx, TARGET_Y, cz);
    }

    // ── Auto-rotate: ramp smoothly to / from a standstill ────────────────────────────────────────────
    const paused =
      reducedRef.current ||
      gliding.current ||
      interaction.active ||
      performance.now() - interaction.lastEnd < AUTO_RESUME_MS ||
      store.hoveredId !== null ||
      store.selectedId !== null ||
      store.listView !== null ||
      document.hidden;
    if (reducedRef.current) {
      ramp.current = 0;
      controls.autoRotate = false;
    } else {
      const goal = paused ? 0 : 1;
      const step = dt / AUTO_RAMP_S;
      ramp.current += THREE.MathUtils.clamp(goal - ramp.current, -step, step);
      controls.autoRotate = true;
      // OrbitControls advances a fixed angle per update(); scale by dt so the speed is frame-rate independent.
      controls.autoRotateSpeed = AUTO_ROTATE_SPEED * smoothstep01(ramp.current) * dt * 60;
    }
  });

  return (
    <>
      <OrthographicCamera
        ref={camRef}
        makeDefault
        position={initial.position}
        zoom={initial.zoom}
        near={0.1}
        far={700}
      />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.5}
        zoomSpeed={0.8}
        screenSpacePanning={false}
        minPolarAngle={POLAR_MIN}
        maxPolarAngle={POLAR_MAX}
        onStart={onStart}
        onEnd={onEnd}
      />
    </>
  );
}
