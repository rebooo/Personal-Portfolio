import { useCallback, useLayoutEffect, useMemo, useRef, type ComponentRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import { CHUNK_GAP, chunks, getChunk, worldBox } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { chunkLayout, sceneExtents, worldYRange } from './layout';
import { characterVisibility } from './occlusion';
import { MAX_DT, interaction, residentPose, smoothstep01 } from './motion';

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
/** Desktop drawer insets (px): it runs from below the top HUD to just above the bottom edge. */
const DRAWER_TOP = 76;
const DRAWER_BOTTOM = 12;

// ── About Me character follow ────────────────────────────────────────────────────────────────────────────────
/** Follow zoom relative to the usual focused-chunk zoom: a gentle push-in that still shows the island around him. */
const FOLLOW_ZOOM = 2;
/** …but never closer than this fraction of the user's own zoom-in limit. */
const FOLLOW_ZOOM_CAP = 0.85;
/** Critically damped follow spring (rad/s): gentle while tracking, a little brisker while flying in. */
const FOLLOW_OMEGA = 2.2;
const ENTRY_OMEGA = 3.4;
/** Seconds over which the fly-in stiffness relaxes into the tracking stiffness. */
const ENTRY_S = 1.8;
const FOLLOW_ZOOM_LAMBDA = 2.8; // ≈ 1.1 s push-in
/** Height above his feet that is kept centred (about mid-torso). */
const BODY_MID = 0.32;
/** How far ahead of a walking character the camera leads, so he walks into the frame rather than out of it. */
const LEAD = 0.3;
/** He counts as visible when at least this much of him (head 0.45, torso 0.35, legs 0.2) is in clear view. */
const VIS_OK = 0.55;
/** How long he must stay hidden before the camera reacts (brief passes behind a post are ignored). */
const HIDDEN_S = 0.25;
/** Upcoming route points (≈ 0.8 s apart) checked for cover ahead, so the camera turns BEFORE he walks behind it. */
const LOOKAHEAD = 3;
const VIS_CHECK_S = 0.1;
/** Look for a clear view this far around (degrees), nearest first; tilting up costs twice as much as orbiting. */
const ORBIT_STEPS = [0, 15, 30, 45, 60, 80, 100, 125, 150, 180];
/** Critically damped orbit spring (rad/s): peaks around 35°/s for a 60° move, settling in ~2 s. */
const ORBIT_OMEGA = 1.8;
/** After an automatic orbit, wait this long before another (no ping-pong along a row of trees). */
const ORBIT_COOLDOWN_S = 1;
/** Never orbit on its own while the visitor is turning the view, nor for this long after. */
const USER_GRACE_MS = 2500;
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
  /** World xz of the focus (chunk centre, the world centre, or the followed character). */
  cx: number;
  cz: number;
  /** Height of the orbit target (the world's mid-height, or the followed character's mid-torso). */
  ty: number;
  zoom: number;
  /** Screen-right shift of the camera target in px (0 = centred); converted with the live zoom. */
  shiftPx: number;
  /** Screen-down shift of the focus in px (0 = centred), so it sits in the middle of the area the drawer leaves free. */
  shiftYPx: number;
  /** Track the owner's character instead of a fixed point (the About Me island). */
  follow: boolean;
}

/** True when the chunk hosts the owner's character and the camera should follow him. */
const followsResident = (id: string | null) => {
  const chunk = getChunk(id);
  return !!chunk && !!chunk.avatar && !chunk.model;
};

function frameFor(id: string | null, w: number, h: number, fit: number): Frame {
  const chunk = getChunk(id);
  if (!chunk) return { cx: worldBox.cx, cz: worldBox.cz, ty: TARGET_Y, zoom: fit, shiftPx: 0, shiftYPx: 0, follow: false };
  const l = chunkLayout(chunk);
  const narrow = w < NARROW;
  const drawerW = narrow ? 0 : Math.min(w * 0.46, 560);
  const freeW = Math.max(200, w - drawerW);
  // A focused chunk should fill ~60 % of the free area: its visual span is the footprint plus a little breathing room.
  const span = Math.max(l.box.maxX - l.box.minX, l.box.maxZ - l.box.minZ, 5) * 1.7;
  const wanted = Math.min((freeW * 0.6) / span, (Math.max(100, h - HUD_PAD) * 0.62) / span);
  const zoom = THREE.MathUtils.clamp(wanted, fit, fit * MAX_FACTOR);
  const frame = { cx: l.cx, cz: l.cz, ty: TARGET_Y, zoom, shiftPx: drawerW / 2, shiftYPx: 0, follow: false };
  if (!followsResident(id)) return frame;
  return {
    ...frame,
    zoom: Math.max(zoom, Math.min(zoom * FOLLOW_ZOOM, fit * MAX_FACTOR * FOLLOW_ZOOM_CAP)),
    shiftYPx: narrow ? 0 : (DRAWER_TOP - DRAWER_BOTTOM) / 2,
    follow: true,
  };
}

/**
 * World xz offset from the frame's focus to the controls target that puts the focus in the free area, for the CURRENT
 * azimuth / tilt / zoom.
 */
function screenShift(f: Frame, cam: THREE.Camera, target: THREE.Vector3, zoom: number, out: THREE.Vector2) {
  if (f.shiftPx === 0 && f.shiftYPx === 0) return out.set(0, 0);
  // Horizontal direction target → camera; screen-right is that direction rotated by -90° about y, and "down the
  // screen" on the ground is towards the camera (foreshortened by the view's elevation).
  const dx = cam.position.x - target.x;
  const dy = cam.position.y - target.y;
  const dz = cam.position.z - target.z;
  const len = Math.hypot(dx, dz) || 1;
  const sinE = Math.max(0.2, dy / (Math.hypot(len, dy) || 1));
  const off = f.shiftPx / zoom;
  const fwd = f.shiftYPx / (zoom * sinE);
  return out.set((dz * off - dx * fwd) / len, (-dx * off - dz * fwd) / len);
}

/** Where the controls target must be so the frame's focus sits in the free area. */
function desiredTarget(f: Frame, cam: THREE.Camera, target: THREE.Vector3, zoom: number, out: THREE.Vector2) {
  screenShift(f, cam, target, zoom, out);
  return out.set(f.cx + out.x, f.cz + out.y);
}

/** Where the owner's character is (mid-torso, leading slightly while he walks); the island centre until he is placed. */
function residentGoal(id: string | null, out: THREE.Vector3): THREE.Vector3 {
  const chunk = getChunk(id);
  if (!chunk) return out.set(worldBox.cx, TARGET_Y, worldBox.cz);
  const l = chunkLayout(chunk);
  if (!residentPose.ready || residentPose.chunkId !== chunk.id) return out.set(l.cx, TARGET_Y, l.cz);
  const [ox, oy, oz] = l.origin;
  const p = residentPose;
  const lead = LEAD * p.walk;
  return out.set(ox + p.x + Math.sin(p.yaw) * lead, oy + p.y + BODY_MID, oz + p.z + Math.cos(p.yaw) * lead);
}

/** World position of the character's feet (no lead), or null until he has been placed. */
function residentFeet(id: string | null, out: THREE.Vector3): THREE.Vector3 | null {
  const chunk = getChunk(id);
  if (!chunk || !residentPose.ready || residentPose.chunkId !== chunk.id) return null;
  const [ox, oy, oz] = chunkLayout(chunk).origin;
  return out.set(ox + residentPose.x, oy + residentPose.y, oz + residentPose.z);
}

/** Unit vector from the target towards an orbit camera at (azimuth, polar), OrbitControls' convention. */
const viewDir = (az: number, polar: number, out: THREE.Vector3) =>
  out.set(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az));

const _dir = new THREE.Vector3();
const visibleFrom = (p: THREE.Vector3, az: number, polar: number) => {
  viewDir(az, polar, _dir);
  return characterVisibility(p.x, p.y, p.z, _dir.x, _dir.y, _dir.z);
};

/**
 * The cheapest nearby view (azimuth, polar) that keeps the longest possible run of `pts` (where he is, then where he is
 * about to walk, nearest first) in clear view, and at least `minRun` of them: small orbits first, then a slight tilt
 * up, preferring the direction the camera last turned. With `current` set (he is hidden right now) and no clear view
 * anywhere, it falls back to the view that shows clearly more of him.
 */
function findClearView(pts: THREE.Vector3[], minRun: number, az: number, polar: number, sign: number, current: number | null) {
  const cands: { az: number; polar: number; cost: number }[] = [];
  const polars = polar - POLAR_MIN > THREE.MathUtils.degToRad(2) ? [polar, POLAR_MIN] : [polar];
  for (const p of polars) {
    for (const deg of ORBIT_STEPS) {
      const tilt = Math.abs(THREE.MathUtils.radToDeg(polar - p));
      if (deg === 0 && tilt === 0) continue;
      for (const sg of deg === 0 || deg === 180 ? [sign] : [sign, -sign]) {
        // A hair of extra cost for turning against the last direction keeps successive moves consistent.
        cands.push({ az: az + sg * THREE.MathUtils.degToRad(deg), polar: p, cost: deg + 2 * tilt + (sg === sign ? 0 : 0.5) });
      }
    }
  }
  cands.sort((a, b) => a.cost - b.cost);
  // One pass: per candidate, how many points in a row stay visible; keep the cheapest view for a longer run.
  let pick: (typeof cands)[number] | null = null;
  let pickRun = minRun - 1;
  let best: (typeof cands)[number] | null = null;
  let bestVis = (current ?? Infinity) + 0.3;
  for (const c of cands) {
    let run = 0;
    while (run < pts.length) {
      const v = visibleFrom(pts[run], c.az, c.polar);
      if (run === 0 && v > bestVis && v < VIS_OK) {
        best = c;
        bestVis = v;
      }
      if (v < VIS_OK) break;
      run++;
    }
    // A longer run is worth at most ~40° more of turning per extra point covered.
    if (run > pickRun && (!pick || c.cost <= pick.cost + 40 * (run - pickRun))) {
      pick = c;
      pickRun = run;
      if (run === pts.length) break;
    }
  }
  return pick ?? best;
}

/** One semi-implicit step of a critically damped spring per axis (velocity in `vel`). */
function springTo(pos: THREE.Vector3, vel: THREE.Vector3, goal: THREE.Vector3, omega: number, dt: number) {
  const k = omega * omega;
  const c = 2 * omega;
  vel.x += ((goal.x - pos.x) * k - vel.x * c) * dt;
  vel.y += ((goal.y - pos.y) * k - vel.y * c) * dt;
  vel.z += ((goal.z - pos.z) * k - vel.z * c) * dt;
  pos.addScaledVector(vel, dt);
}

const _goal = new THREE.Vector2();
const _resident = new THREE.Vector3();
const _feet = new THREE.Vector3();
const _future = Array.from({ length: LOOKAHEAD }, () => new THREE.Vector3());
const _off = new THREE.Vector3();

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

  const frame = useRef<Frame>({ cx: worldBox.cx, cz: worldBox.cz, ty: TARGET_Y, zoom: 1, shiftPx: 0, shiftYPx: 0, follow: false });
  const gliding = useRef(false);
  /** Follow-camera state: the smoothed focus point, its velocity, and the remaining fly-in (1 → 0). */
  const follow = useRef({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    entry: 0,
    /** Line of sight: seconds he has been hidden, time to the next check, and the automatic orbit (if any). */
    hidden: 0,
    check: 0,
    cooldown: 0,
    orbiting: false,
    goalAz: 0,
    goalPolar: 0,
    vAz: 0,
    vPolar: 0,
    sign: 1,
  });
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
  const moveTo = (cam: THREE.Camera, t: THREE.Vector3, x: number, z: number, y = t.y) => {
    cam.position.x += x - t.x;
    cam.position.y += y - t.y;
    cam.position.z += z - t.z;
    t.set(x, y, z);
  };

  /** A new frame for the selection, keeping the follow camera's live focus when it is already tracking. */
  const setFrame = (sel: string | null, w: number, h: number) => {
    const f = frameFor(sel, w, h, fit);
    if (f.follow && follow.current.active) {
      f.cx = follow.current.pos.x;
      f.cz = follow.current.pos.z;
      f.ty = follow.current.pos.y;
    }
    frame.current = f;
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
    setFrame(sel, size.width, size.height);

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
    if (sel) moveTo(cam, controls.target, g.x, g.y, frame.current.ty);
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
    if (previous !== selectedId) follow.current.active = false; // a new selection always flies in afresh
    setFrame(selectedId, size.width, size.height);
    controls.enablePan = selectedId === null; // while a chunk is framed, panning would fight the tracking

    if (previous === undefined) return; // initial placement is handled above
    if (previous === selectedId) return;

    if (reducedRef.current) {
      gliding.current = false;
      controls.enabled = true;
      cam.zoom = frame.current.zoom;
      cam.updateProjectionMatrix();
      const g = desiredTarget(frame.current, cam, controls.target, cam.zoom, _goal);
      moveTo(cam, controls.target, g.x, g.y, frame.current.ty);
    } else {
      gliding.current = true;
      controls.enabled = false; // no user input while gliding
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, defaultCamera]);

  /**
   * Line of sight while following: when trees, the cottage or another island hide him for a moment, orbit (or tilt up
   * slightly) along a soft spring to the nearest view where he is in the clear, then hold that view.
   */
  const keepInSight = (cam: THREE.Camera, t: THREE.Vector3, dt: number) => {
    const fl = follow.current;
    const id = useWorldStore.getState().selectedId;
    if (interaction.active || performance.now() - interaction.lastEnd < USER_GRACE_MS) {
      // The visitor is steering: never fight them.
      fl.orbiting = false;
      fl.hidden = 0;
      fl.vAz = fl.vPolar = 0;
      return;
    }
    _off.copy(cam.position).sub(t);
    const r = _off.length();
    const az = Math.atan2(_off.x, _off.z);
    const polar = Math.acos(THREE.MathUtils.clamp(_off.y / r, -1, 1));

    if (!fl.orbiting) {
      fl.cooldown = Math.max(0, fl.cooldown - dt);
      fl.check -= dt;
      if (fl.check > 0) return;
      fl.check = VIS_CHECK_S;
      const feet = residentFeet(id, _feet);
      if (!feet) return;
      const seen = visibleFrom(feet, az, polar);
      fl.hidden = seen < VIS_OK ? fl.hidden + VIS_CHECK_S : 0;
      if (fl.cooldown > 0) return;

      // Where he is about to walk (world space), nearest first.
      const chunk = getChunk(id);
      const future: THREE.Vector3[] = [];
      if (chunk) {
        const [ox, oy, oz] = chunkLayout(chunk).origin;
        const f = residentPose.future;
        for (let n = 0; n < Math.min(LOOKAHEAD, residentPose.futureCount); n++) {
          future.push(_future[n].set(ox + f[n * 3], oy + f[n * 3 + 1], oz + f[n * 3 + 2]));
        }
      }
      const reactive = fl.hidden >= HIDDEN_S;
      // Anticipate: he is in view now, but the route ahead disappears behind something.
      const blindAhead = seen >= VIS_OK && future.some((p) => visibleFrom(p, az, polar) < VIS_OK);
      if (!reactive && !blindAhead) return;

      // Ahead of time, only turn to a view that keeps him in sight on his way; when he is hidden, any clear view.
      const view = findClearView([feet, ...future], reactive ? 1 : 2, az, polar, fl.sign, reactive ? seen : null);
      fl.hidden = 0;
      if (!view) {
        fl.cooldown = ORBIT_COOLDOWN_S; // nowhere better nearby: try again in a moment
        return;
      }
      fl.goalAz = view.az;
      fl.goalPolar = THREE.MathUtils.clamp(view.polar, POLAR_MIN, POLAR_MAX);
      const turn = Math.atan2(Math.sin(view.az - az), Math.cos(view.az - az));
      if (Math.abs(turn) > 1e-3) fl.sign = Math.sign(turn);
      fl.vAz = fl.vPolar = 0;
      fl.orbiting = true;
    }

    // Glide around the target on a critically damped spring (eased start, no overshoot).
    const dAz = Math.atan2(Math.sin(fl.goalAz - az), Math.cos(fl.goalAz - az));
    const dPolar = fl.goalPolar - polar;
    let nAz = fl.goalAz;
    let nPolar = fl.goalPolar;
    if (!reducedRef.current) {
      const k = ORBIT_OMEGA * ORBIT_OMEGA;
      const c = 2 * ORBIT_OMEGA;
      fl.vAz += (dAz * k - fl.vAz * c) * dt;
      fl.vPolar += (dPolar * k - fl.vPolar * c) * dt;
      nAz = az + fl.vAz * dt;
      nPolar = THREE.MathUtils.clamp(polar + fl.vPolar * dt, POLAR_MIN, POLAR_MAX);
    }
    if (reducedRef.current || (Math.abs(dAz) < 0.002 && Math.abs(dPolar) < 0.002 && Math.abs(fl.vAz) < 0.01)) {
      nAz = fl.goalAz;
      nPolar = fl.goalPolar;
      fl.orbiting = false;
      fl.cooldown = ORBIT_COOLDOWN_S;
    }
    viewDir(nAz, nPolar, _off).multiplyScalar(r);
    cam.position.copy(t).add(_off);
  };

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

    if (!f.follow) follow.current.active = false;

    if (f.follow && store.selectedId !== null) {
      // ── About Me: follow the owner's character with a critically damped spring (no overshoot, eased start). ──
      const fl = follow.current;
      if (!fl.active) {
        // Start from whatever is in the middle of the free area right now, so the fly-in never jumps.
        screenShift(f, cam, t, cam.zoom, _goal);
        fl.pos.set(t.x - _goal.x, t.y, t.z - _goal.y);
        fl.vel.set(0, 0, 0);
        fl.entry = 1;
        fl.active = true;
        fl.hidden = 0;
        fl.check = 0;
        fl.cooldown = 0;
        fl.orbiting = false;
      }
      const goal = residentGoal(store.selectedId, _resident);
      if (reducedRef.current) {
        fl.pos.copy(goal);
        fl.vel.set(0, 0, 0);
        fl.entry = 0;
      } else {
        fl.entry = Math.max(0, fl.entry - dt / ENTRY_S);
        const omega = THREE.MathUtils.lerp(FOLLOW_OMEGA, ENTRY_OMEGA, smoothstep01(fl.entry));
        springTo(fl.pos, fl.vel, goal, omega, dt);
      }
      f.cx = fl.pos.x;
      f.cz = fl.pos.z;
      f.ty = fl.pos.y;
      keepInSight(cam, t, dt);
      if (gliding.current) {
        // Fly-in: push the zoom in gently; user input resumes once he is framed.
        cam.zoom = THREE.MathUtils.damp(cam.zoom, f.zoom, FOLLOW_ZOOM_LAMBDA, dt);
        cam.updateProjectionMatrix();
        if (fl.pos.distanceTo(goal) < 0.12 && Math.abs(cam.zoom - f.zoom) < f.zoom * 0.01) {
          gliding.current = false;
          controls.enabled = true;
        }
      }
      // The target depends on the live zoom and azimuth, so orbiting / zooming keeps him in place.
      const g = desiredTarget(f, cam, t, cam.zoom, _goal);
      moveTo(cam, t, g.x, g.y, f.ty);
      cam.lookAt(t);
    } else if (gliding.current) {
      cam.zoom = THREE.MathUtils.damp(cam.zoom, f.zoom, GLIDE_LAMBDA, dt);
      cam.updateProjectionMatrix();
      // The goal depends on the live zoom (shift in px → world units), so it is recomputed every frame.
      const g = desiredTarget(f, cam, t, cam.zoom, _goal);
      moveTo(
        cam,
        t,
        THREE.MathUtils.damp(t.x, g.x, GLIDE_LAMBDA, dt),
        THREE.MathUtils.damp(t.z, g.y, GLIDE_LAMBDA, dt),
        THREE.MathUtils.damp(t.y, f.ty, GLIDE_LAMBDA, dt),
      );
      if (
        Math.abs(t.x - g.x) < 0.004 &&
        Math.abs(t.z - g.y) < 0.004 &&
        Math.abs(t.y - f.ty) < 0.004 &&
        Math.abs(cam.zoom - f.zoom) < f.zoom * 0.002
      ) {
        cam.zoom = f.zoom;
        cam.updateProjectionMatrix();
        desiredTarget(f, cam, t, cam.zoom, _goal);
        moveTo(cam, t, _goal.x, _goal.y, f.ty);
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
