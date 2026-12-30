import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ComponentRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import { CHUNK_GAP, chunks, getChunk, worldBox } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { chunkLayout, sceneExtents, worldYRange } from './layout';
import { SEA_LEVEL } from './skyLayers';
import { characterVisibility } from './occlusion';
import { MAX_DT, interaction, residentPose, smoothstep01 } from './motion';

// Opening view across both rows of islands.
const DIR = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(51), THREE.MathUtils.degToRad(24));
/** Orthographic camera distance from the target: far enough that the whole cloud field stays between the near and far planes. */
const DIST = 160;
const OFFSET = DIR.clone().multiplyScalar(DIST);
/** Polar angle (from +y) of the initial view 51°; the user may only tilt a few degrees either way. */
const POLAR_MIN = THREE.MathUtils.degToRad(50);
const POLAR_MAX = THREE.MathUtils.degToRad(64);

// Vertical extent of the "world" we want visible, derived from the generated chunks: the tallest surface (props,
// trees, peaks) down to the deepest underside tip, plus room for the bob.
const Y_RANGE = worldYRange();
const Y_TOP = Y_RANGE.top + 0.35;
// Roots under the cloud sea are not part of the picture.
const Y_BOTTOM = Math.max(Y_RANGE.bottom - 0.35, SEA_LEVEL);
const TARGET_Y = (Y_TOP + Y_BOTTOM) / 2;

const HUD_PAD = 130; // px reserved for HUD / breathing room when fitting vertically
const NARROW = 768;
/** Critically damped glide spring (rad/s): eases in and out, 99 % there after ≈ 0.8 s. */
const GLIDE_OMEGA = 8.5;
/** A glide ends once everything is this close: px for the target, log zoom / radians for the view (≈ 0.15 px at 1000 px from the centre). */
const GLIDE_END_PX = 0.15;
const GLIDE_END_VIEW = 1.5e-4;

/** Drag inertia (1/s): 8 % per frame at 60 Hz. Twice that while the pointer is down, so the view stays close to the hand. */
const COAST_LAMBDA = -Math.log(0.92) * 60;
/** Wheel and button zoom easing (1/s): 90 % there after ≈ 130 ms. */
const ZOOM_LAMBDA = 18;
/** Log zoom per 100 px of wheel, one ordinary mouse notch. */
const ZOOM_NOTCH = -Math.log(0.95) * 0.8;
/** Log zoom per px of trackpad scrolling, which arrives as many small deltas. */
const ZOOM_PX = 0.0014;
/** Most a single wheel event may count for: notches, and log zoom for a trackpad pinch (which reports 100 px per e-fold). */
const WHEEL_MAX = 3;
const PINCH_MAX = 0.2;
/** Desktop drawer insets (px): it runs from below the top HUD to just above the bottom edge. */
const DRAWER_TOP = 94;
const DRAWER_BOTTOM = 18;

// ── About Me character follow ────────────────────────────────────────────────────────────────────────────────
/** Follow zoom relative to the usual focused-chunk zoom: a gentle push-in that still shows the island around him. */
const FOLLOW_ZOOM = 2;
/** …but never closer than this fraction of the user's own zoom-in limit. */
const FOLLOW_ZOOM_CAP = 0.85;
/** Critically damped follow spring (rad/s): gentle while tracking, a little brisker while flying in. */
const FOLLOW_OMEGA = 1.9;
const ENTRY_OMEGA = 3.4;
/** Seconds over which the fly-in stiffness relaxes into the tracking stiffness. */
const ENTRY_S = 1.8;
const ENTRY_ZOOM_OMEGA = 4.5; // push-in done as the fly-in ends (ENTRY_S)
/** Height above his feet that is kept centred (about mid-torso). */
const BODY_MID = 0.32;
/** How far ahead of a walking character the camera leads, so he walks into the frame rather than out of it. */
const LEAD = 0.2;
/** The lead swings round slowly (1/s) when he turns a corner or about-turns, so the frame never lurches sideways. */
const LEAD_LAMBDA = 1.2;
/**
 * How much of him counts as "well in view" (head and most of the body; a hidden foot or shoulder is fine – the
 * see-through outline covers the rest). Sample weights in occlusion.ts add up to 1.
 */
const VIS_OK = 0.7;
/** Mostly hidden (less than this much of him in view): adjust at once. */
const VIS_POOR = 0.45;
/** In between (partly hidden): adjust only once it lasts this long, so a passing branch never moves the camera. */
const PARTIAL_S = 0.4;
/** Upcoming route points (≈ 0.8 s apart) checked for cover ahead, so the camera adjusts BEFORE he walks behind it. */
const LOOKAHEAD = 3;
/** Line-of-sight check interval (s): a handful of rays, cheap enough to run ~20× a second. */
const VIS_CHECK_S = 0.05;
/** Small adjustments only (degrees per move, nearest first); tilting up costs twice as much as orbiting. */
const ORBIT_STEPS = [0, 8, 15, 22, 30, 36];
/** The view never wanders further than this (degrees) from its home angle (where following began, or where the
 *  visitor last left it), so adjustments can never add up to a half turn. */
const HOME_RANGE = 60;
/** Cost per degree away from home: among equally good views, the one nearer home wins. */
const HOME_COST = 0.35;
/** Small extra cost (degrees) for turning back against the previous adjustment, so nothing see-saws. */
const REVERSE_COST = 8;
/** Once home shows him well (and where he is heading) for this long, drift back to it. */
const HOME_RETURN_S = 2.5;
/**
 * Orbit easing. The camera follows a soft "aim" that itself eases towards the chosen view (AIM_LAMBDA, 1/s), through a
 * critically damped spring (ORBIT_OMEGA, rad/s). The two together give an S-curve: each adjustment gathers speed
 * gently, glides, and settles without a kick at the start or an overshoot at the end. A 20° adjustment peaks around
 * 17°/s and is 90 % done at ~1.7 s.
 */
const ORBIT_OMEGA = 3;
const AIM_LAMBDA = 3.5;
/** After an adjustment made AHEAD of time (or a drift home), wait this long before the next one of those. */
const ORBIT_COOLDOWN_S = 1.2;
/** After a search finds nothing better, wait this long before searching again. */
const SEARCH_RETRY_S = 0.5;
/** Never orbit on its own while the visitor is turning the view, nor for this long after. */
const USER_GRACE_MS = 1000;
/** Zoom-out limit relative to the fit zoom: the archipelago alone in its sea of clouds (and still inside `CloudSea`). */
const MIN_FACTOR = 0.55;
const MAX_FACTOR = 4.5; // chunks are bigger and carry fine detail: allow a closer look

/**
 * Fit zoom (px per world unit) of the current viewport, published for the mail balloon: it slips out of
 * frame as `camera.zoom / cameraFit.current` rises above 1 (everything just fits).
 */
export const cameraFit = { current: 1 };

const AUTO_ROTATE_SPEED = 0.05; // OrbitControls units (2π/60 rad/s per unit at 60 fps) ≈ 0.3°/s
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
    for (const t of l.data.tips) out.push([ox + t[0] - worldBox.cx, Math.max(oy + t[1] - 0.35, SEA_LEVEL) - TARGET_Y, oz + t[2] - worldBox.cz]);
    out.push([ox - worldBox.cx, Math.max(l.bottomY - 0.35, SEA_LEVEL) - TARGET_Y, oz - worldBox.cz]);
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
  const margin = 1.03;
  const zx = w / (2 * ex * margin);
  // The top and bottom HUDs occupy the corners. Use that extra space on laptops,
  // but keep the full projected vertical extent within tall displays.
  const zy = Math.min(h - 12, Math.max(100, h - HUD_PAD) * 1.17) / (2 * ey * margin);
  return Math.max(4, Math.min(zx, zy));
}

/** Arrival: seconds it takes to come up out of a wide, turned, low view and settle on the opening one. */
const ARRIVAL_S = 4.2;
const ARRIVAL_ZOOM = 0.62;
const ARRIVAL_TURN = THREE.MathUtils.degToRad(-34);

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
  const narrow = w < NARROW && (h > 570 || w <= h);
  const short = w < NARROW && !narrow;
  const drawerW = narrow ? 0 : short ? w * 0.52 : Math.min(w * 0.46, 560);
  const freeW = Math.max(200, w - drawerW);
  // Fit the highest prop and the tapered tip within the area left by the drawer.
  const span = Math.max(l.box.maxX - l.box.minX, l.box.maxZ - l.box.minZ, 5) * 1.36;
  const freeH = narrow ? h * 0.4 : short ? h : Math.max(100, h - HUD_PAD);
  const wanted = Math.min((freeW * 0.83) / span, (freeH * 0.88) / Math.max(10, l.topY - l.bottomY));
  const zoom = THREE.MathUtils.clamp(wanted, fit, fit * MAX_FACTOR);
  const frame = {
    cx: l.cx, cz: l.cz, ty: (l.topY + l.bottomY) / 2, zoom,
    shiftPx: drawerW / 2,
    shiftYPx: narrow ? -0.30 * h : short ? 0 : (DRAWER_TOP - DRAWER_BOTTOM) / 2,
    follow: false,
  };
  if (!followsResident(id)) return frame;
  return {
    ...frame,
    zoom: Math.max(zoom, Math.min(zoom * FOLLOW_ZOOM, fit * MAX_FACTOR * FOLLOW_ZOOM_CAP)),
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

/** Where the owner's character is (mid-torso, plus the smoothed lead); the island centre until he is placed. */
function residentGoal(id: string | null, lead: THREE.Vector2, out: THREE.Vector3): THREE.Vector3 {
  const chunk = getChunk(id);
  if (!chunk) return out.set(worldBox.cx, TARGET_Y, worldBox.cz);
  const l = chunkLayout(chunk);
  if (!residentPose.ready || residentPose.chunkId !== chunk.id) return out.set(l.cx, TARGET_Y, l.cz);
  const [ox, oy, oz] = l.origin;
  const p = residentPose;
  return out.set(ox + p.x + lead.x, oy + p.y + BODY_MID, oz + p.z + lead.y);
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

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The cheapest small adjustment (azimuth, polar) that keeps the longest possible run of `pts` (where he is, then where
 * he is about to walk, nearest first) well in view, and at least `minRun` of them. Only small turns (ORBIT_STEPS) and
 * a slight tilt up are considered, never further than HOME_RANGE from home, and views nearer home are preferred. With
 * `current` set (he is hidden right now) and no good view in reach, it falls back to the one that shows clearly more of
 * him – or nothing, and the camera simply holds.
 */
function findClearView(
  pts: THREE.Vector3[],
  minRun: number,
  az: number,
  polar: number,
  sign: number,
  homeAz: number,
  current: number | null,
  here = false,
  lock = false,
) {
  const cands: { az: number; polar: number; cost: number }[] = [];
  const polars = polar - POLAR_MIN > THREE.MathUtils.degToRad(2) ? [polar, POLAR_MIN] : [polar];
  const range = THREE.MathUtils.degToRad(HOME_RANGE);
  for (const p of polars) {
    for (const deg of ORBIT_STEPS) {
      const tilt = Math.abs(THREE.MathUtils.radToDeg(polar - p));
      if (deg === 0 && tilt === 0 && !here) continue; // `here`: mid-turn, simply stopping where it is is an option
      // `lock` (mid-turn): keep turning the same way, or stop.
      for (const sg of deg === 0 || lock ? [sign] : [sign, -sign]) {
        const cAz = az + sg * THREE.MathUtils.degToRad(deg);
        const fromHome = Math.abs(wrapAngle(cAz - homeAz));
        if (fromHome > range) continue;
        const cost = deg + 2 * tilt + (sg === sign ? 0 : REVERSE_COST) + HOME_COST * THREE.MathUtils.radToDeg(fromHome);
        cands.push({ az: cAz, polar: p, cost });
      }
    }
  }
  cands.sort((a, b) => a.cost - b.cost);
  // One pass: per candidate, how many points in a row stay well in view; keep the cheapest view for a longer run.
  let pick: (typeof cands)[number] | null = null;
  let pickRun = minRun - 1;
  let best: (typeof cands)[number] | null = null;
  let bestVis = (current ?? Infinity) + 0.15;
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
    // A longer run is worth at most ~15° more of turning per extra point covered.
    if (run > pickRun && (!pick || c.cost <= pick.cost + 15 * (run - pickRun))) {
      pick = c;
      pickRun = run;
      if (run === pts.length) break;
    }
  }
  return pick ?? best;
}

/** Critically damped spring per axis (velocity in `vel`), solved exactly so it is stable and the same at any frame rate. */
function springTo(pos: THREE.Vector3, vel: THREE.Vector3, goal: THREE.Vector3, omega: number, dt: number) {
  const decay = Math.exp(-omega * dt);
  for (let n = 0; n < 3; n++) {
    const g = goal.getComponent(n);
    const v = vel.getComponent(n);
    const e = pos.getComponent(n) - g;
    const j = (v + omega * e) * dt;
    pos.setComponent(n, g + (e + j) * decay);
    vel.setComponent(n, (v - omega * j) * decay);
  }
}

const _goal = new THREE.Vector2();
const _resident = new THREE.Vector3();
const _feet = new THREE.Vector3();
const _future = Array.from({ length: LOOKAHEAD }, () => new THREE.Vector3());
const _off = new THREE.Vector3();
const _next = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _view = new THREE.Vector3();
const _viewGoal = new THREE.Vector3();

/** Orthographic iso camera + orbit (azimuth), tightly tilt-clamped, with auto-rotate, focus gliding and pan clamps. */
export function CameraRig() {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const camRef = useRef<THREE.OrthographicCamera>(null);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const defaultCamera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const reset = useWorldStore(s => s.reset);
  const lastReset = useRef(reset);
  const resetting = useRef(false);
  const selectedId = useWorldStore((s) => s.selectedId);

  const frame = useRef<Frame>({ cx: worldBox.cx, cz: worldBox.cz, ty: TARGET_Y, zoom: 1, shiftPx: 0, shiftYPx: 0, follow: false });
  const gliding = useRef(false);
  /** Glide velocities, carried over when the destination changes: the target's, and (log zoom, azimuth, polar). */
  const glide = useRef({ vel: new THREE.Vector3(), view: new THREE.Vector3() });
  /** Zoom that wheel and buttons ease towards (0 = none), and the zoom last set on the way: if it differs, something else took over. */
  const zoomGoal = useRef({ to: 0, at: 0 });
  /** Follow-camera state: the smoothed focus point, its velocity, and the remaining fly-in (1 → 0). */
  const follow = useRef({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    entry: 0,
    /** Line of sight: time to the next check / search, the anticipation cooldown, and the automatic orbit. */
    check: 0,
    retry: 0,
    anticipated: false,
    /** Seconds he has been partly hidden from the view being judged. */
    partial: 0,
    /** Home view: where following began or the visitor last left it; seconds it has shown him well. */
    homeAz: 0,
    homePolar: 0,
    homeSet: false,
    homeOk: 0,
    /** Smoothed lead ahead of him (world xz). */
    lead: new THREE.Vector2(),
    cooldown: 0,
    orbiting: false,
    goalAz: 0,
    goalPolar: 0,
    aimAz: 0,
    aimPolar: 0,
    vAz: 0,
    vPolar: 0,
    sign: 1,
  });
  const placedFor = useRef<unknown>(null); // controls instance the initial placement was applied to
  const prevSel = useRef<string | null | undefined>(undefined);
  const prevFit = useRef(0);
  const driftTime = useRef(0);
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

  const arrival = useRef(reduced ? 1 : 0);

  const onStart = useCallback(() => {
    interaction.active = true;
    arrival.current = 1; // the visitor has taken the wheel
    window.dispatchEvent(new Event('map-steered'));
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

  /** Drop any inertia left in the controls, so nothing resumes when they are enabled again after a glide. */
  const settle = (cam: THREE.Camera, controls: NonNullable<typeof controlsRef.current>) => {
    _off.copy(cam.position);
    _next.copy(controls.target);
    controls.autoRotate = false;
    controls.enableDamping = false; // an undamped update spends all that is left
    controls.update();
    controls.enableDamping = true;
    cam.position.copy(_off);
    controls.target.copy(_next);
    cam.lookAt(_next);
  };

  /** One glide step of the zoom and the view direction. The direction heads for the opening one on a reset; otherwise it coasts to rest. */
  const glideView = (cam: THREE.OrthographicCamera, t: THREE.Vector3, zoom: number, omega: number, dt: number) => {
    const vel = glide.current.view;
    // From the camera itself: the controls do not refresh their own angles while they are disabled for a glide.
    _off.copy(cam.position).sub(t);
    const r = _off.length();
    const az = Math.atan2(_off.x, _off.z);
    const polar = Math.acos(THREE.MathUtils.clamp(_off.y / r, -1, 1));
    _view.set(Math.log(cam.zoom), az, polar);
    if (resetting.current) _viewGoal.set(Math.log(zoom), az + wrapAngle(Math.atan2(DIR.x, DIR.z) - az), Math.acos(DIR.y));
    else _viewGoal.set(Math.log(zoom), az + vel.y / omega, polar + vel.z / omega);
    springTo(_view, vel, _viewGoal, omega, dt);
    cam.zoom = Math.exp(_view.x);
    cam.updateProjectionMatrix();
    viewDir(_view.y, _view.z, _off);
    cam.position.copy(t).addScaledVector(_off, r);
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
    const goal = zoomGoal.current;
    let zoomTo = 0;

    if (placedFor.current !== controls) {
      placedFor.current = controls;
      controls.target.set(worldBox.cx, TARGET_Y, worldBox.cz);
      cam.position.set(worldBox.cx + OFFSET.x, TARGET_Y + OFFSET.y, worldBox.cz + OFFSET.z);
      cam.zoom = frame.current.zoom;
    } else if (sel) {
      cam.zoom = frame.current.zoom;
    } else {
      // Keep the user's zoom ratio across a resize instead of resetting the view.
      const ratio = fit / (prevFit.current || fit);
      // A zoom still easing carries on.
      if (goal.to && goal.at === cam.zoom) zoomTo = THREE.MathUtils.clamp(goal.to * ratio, controls.minZoom, controls.maxZoom);
      cam.zoom = THREE.MathUtils.clamp(cam.zoom * ratio, controls.minZoom, controls.maxZoom);
    }
    prevFit.current = fit;
    goal.to = zoomTo;
    goal.at = cam.zoom;
    glide.current.vel.set(0, 0, 0);
    glide.current.view.set(0, 0, 0);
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
    if (previous !== selectedId) {
      if (follow.current.active) {
        glide.current.vel.copy(follow.current.vel);
        if (follow.current.orbiting) {
          glide.current.view.y = follow.current.vAz;
          glide.current.view.z = follow.current.vPolar;
        }
      }
      follow.current.active = false; // a new selection always flies in afresh
    }
    setFrame(selectedId, size.width, size.height);
    controls.enablePan = selectedId === null; // while a chunk is framed, panning would fight the tracking

    if (previous === undefined) return; // initial placement is handled above
    const home = lastReset.current !== reset;
    lastReset.current = reset;
    if (previous === selectedId && !home) return;
    resetting.current = home;
    zoomGoal.current.to = 0;
    settle(cam, controls);
    if (home) {
      arrival.current = 1;
      driftTime.current = 0;
      if (reducedRef.current) cam.position.copy(controls.target).add(OFFSET);
    }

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
  }, [selectedId, defaultCamera, reset]);

  // Wheel and zoom buttons set a goal that the frame loop eases towards. Touch pinch stays with the controls, direct.
  const canvas = useThree((s) => (s.events.connected as HTMLElement | undefined) ?? s.gl.domElement);
  useEffect(() => {
    const zoomBy = (step: number) => {
      const cam = camRef.current;
      const controls = controlsRef.current;
      if (!cam || !controls || !controls.enabled) return;
      const goal = zoomGoal.current;
      const from = goal.to && goal.at === cam.zoom ? goal.to : cam.zoom;
      goal.to = THREE.MathUtils.clamp(from * Math.exp(step), controls.minZoom, controls.maxZoom);
      if (reducedRef.current) {
        cam.zoom = goal.to;
        cam.updateProjectionMatrix();
      }
      goal.at = cam.zoom;
      arrival.current = 1;
      interaction.lastEnd = performance.now();
    };
    const onButton = (event: Event) => zoomBy(Math.log((event as CustomEvent<number>).detail));
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!controlsRef.current?.enabled) return;
      event.stopPropagation(); // caught on the way down, so the controls' own stepped zoom never sees it
      if (event.deltaY === 0) return;
      const lines = event.deltaMode === 1 ? 1 / 3 : event.deltaMode === 2 ? 1 : 0;
      // A mouse wheel turns in whole notches of 120, whatever px the display scale makes of them.
      const ticks = -((event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0) / 120;
      const notches = ticks && Number.isInteger(ticks) ? ticks : event.deltaY * (lines || ZOOM_PX / ZOOM_NOTCH);
      zoomBy(event.ctrlKey
        ? -THREE.MathUtils.clamp(event.deltaY * (lines || 0.01), -PINCH_MAX, PINCH_MAX)
        : -THREE.MathUtils.clamp(notches, -WHEEL_MAX, WHEEL_MAX) * ZOOM_NOTCH);
      window.dispatchEvent(new Event('map-steered')); // also wakes the frame loop
    };
    window.addEventListener('map-zoom', onButton);
    canvas.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('map-zoom', onButton);
      canvas.removeEventListener('wheel', onWheel, { capture: true });
    };
  }, [canvas]);

  /**
   * Line of sight while following: when trees, the cottage or another island hide most of him (or are about to, along
   * his route), make a small, smooth adjustment (at most ~36°, never more than 60° from home) to a view where he is
   * well in view; otherwise hold, and drift back home once it shows him well again.
   */
  const keepInSight = (cam: THREE.Camera, t: THREE.Vector3, dt: number) => {
    const fl = follow.current;
    const id = useWorldStore.getState().selectedId;
    if (interaction.active || performance.now() - interaction.lastEnd < USER_GRACE_MS) {
      // The visitor is steering: never fight them, and treat wherever they leave the view as its new home.
      fl.orbiting = false;
      fl.vAz = fl.vPolar = 0;
      fl.homeSet = false;
      return;
    }
    _off.copy(cam.position).sub(t);
    const r = _off.length();
    const az = Math.atan2(_off.x, _off.z);
    const polar = Math.acos(THREE.MathUtils.clamp(_off.y / r, -1, 1));
    if (!fl.homeSet) {
      fl.homeAz = az;
      fl.homePolar = polar;
      fl.homeSet = true;
    }

    const startMove = (goalAz: number, goalPolar: number, anticipated: boolean) => {
      fl.goalAz = goalAz;
      fl.goalPolar = THREE.MathUtils.clamp(goalPolar, POLAR_MIN, POLAR_MAX);
      const turn = wrapAngle(goalAz - az);
      if (Math.abs(turn) > 1e-3) fl.sign = Math.sign(turn);
      // From rest the aim starts where the camera is; mid-turn the aim and velocity carry on, so nothing jerks.
      if (!fl.orbiting) {
        fl.aimAz = az;
        fl.aimPolar = polar;
      }
      fl.orbiting = true;
      fl.anticipated = anticipated;
      fl.partial = 0;
      fl.homeOk = 0;
    };

    fl.cooldown = Math.max(0, fl.cooldown - dt);
    fl.retry = Math.max(0, fl.retry - dt);
    fl.check -= dt;
    if (fl.check <= 0) {
      fl.check = VIS_CHECK_S;
      const feet = residentFeet(id, _feet);
      if (feet) {
        // Judge the view the camera is settling on: the current one, or the goal of an adjustment under way.
        const jAz = fl.orbiting ? fl.goalAz : az;
        const jPolar = fl.orbiting ? fl.goalPolar : polar;
        const seen = visibleFrom(feet, jAz, jPolar);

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
        // Mostly hidden: adjust at once (mid-adjustment too). Partly hidden: only once it lasts. Well in view but the
        // route just ahead goes mostly out of sight: adjust ahead of time.
        fl.partial = seen < VIS_OK ? fl.partial + VIS_CHECK_S : 0;
        const hidden = fl.orbiting ? seen < VIS_POOR : seen < VIS_POOR || fl.partial >= PARTIAL_S;
        const blindAhead =
          !fl.orbiting && !hidden && fl.cooldown <= 0 && future.slice(0, 2).some((p) => visibleFrom(p, jAz, jPolar) < VIS_POOR);
        if ((hidden || blindAhead) && fl.retry <= 0) {
          const view = findClearView([feet, ...future], hidden ? 1 : 2, az, polar, fl.sign, fl.homeAz, hidden ? seen : null, fl.orbiting, fl.orbiting);
          if (view) startMove(view.az, view.polar, !hidden);
          else fl.retry = SEARCH_RETRY_S; // nothing better within a small adjustment: hold (the outline shows him)
        } else if (!fl.orbiting && !hidden && fl.cooldown <= 0) {
          // Drift back home once home shows him (and where he is heading) well for a while.
          const away = Math.abs(wrapAngle(az - fl.homeAz)) > THREE.MathUtils.degToRad(6) || Math.abs(polar - fl.homePolar) > THREE.MathUtils.degToRad(2);
          const homeGood = away && [feet, ...future].every((p) => visibleFrom(p, fl.homeAz, fl.homePolar) >= VIS_OK);
          fl.homeOk = homeGood ? fl.homeOk + VIS_CHECK_S : 0;
          if (fl.homeOk >= HOME_RETURN_S) {
            const step = THREE.MathUtils.degToRad(ORBIT_STEPS[ORBIT_STEPS.length - 1]);
            const back = THREE.MathUtils.clamp(wrapAngle(fl.homeAz - az), -step, step);
            startMove(az + back, fl.homePolar, true);
          }
        }
      }
    }
    if (!fl.orbiting) return;

    // Glide: the aim eases towards the goal, and the camera follows the aim on a critically damped spring.
    const wrap = wrapAngle;
    const ease = 1 - Math.exp(-AIM_LAMBDA * dt);
    fl.aimAz += wrap(fl.goalAz - fl.aimAz) * ease;
    fl.aimPolar += (fl.goalPolar - fl.aimPolar) * ease;
    const dAz = wrap(fl.aimAz - az);
    const dPolar = fl.aimPolar - polar;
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
    const settled =
      Math.abs(wrap(fl.goalAz - az)) < 0.002 &&
      Math.abs(fl.goalPolar - polar) < 0.002 &&
      Math.abs(fl.vAz) < 0.005 &&
      Math.abs(fl.vPolar) < 0.005;
    if (reducedRef.current || settled) {
      nAz = fl.goalAz;
      nPolar = fl.goalPolar;
      fl.orbiting = false;
      fl.vAz = fl.vPolar = 0;
      if (fl.anticipated) fl.cooldown = ORBIT_COOLDOWN_S;
    }
    viewDir(nAz, nPolar, _off).multiplyScalar(r);
    cam.position.copy(t).add(_off);
  };

  // Just before the controls update (drei runs them at priority -1). They apply `dampingFactor` once per update, so it has
  // to follow the frame time; the frame below sets it to 0 again, and pointer events in between only add to the inertia.
  useFrame((_, rawDt) => {
    const lambda = interaction.active ? COAST_LAMBDA * 2 : COAST_LAMBDA;
    if (controlsRef.current) controlsRef.current.dampingFactor = 1 - Math.exp(-lambda * Math.min(rawDt, MAX_DT));
  }, -2);

  // Mounted ahead of everything that projects with the camera, so it must leave the camera's matrices current.
  useFrame((_, rawDt) => {
    const cam = camRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls || defaultCamera !== cam || controls.object !== cam) {
      cam?.updateMatrixWorld();
      return;
    }
    controls.dampingFactor = 0;
    const dt = Math.min(rawDt, MAX_DT);
    const t = controls.target;
    const f = frame.current;
    const store = useWorldStore.getState();

    if (interaction.active && store.hoveredId !== null) {
      // A drag began over a chunk: drop its hover state (wheel zoom never counts as active).
      store.hover(null);
      document.body.style.cursor = '';
    }

    if (!f.follow) follow.current.active = false;

    if (arrival.current < 1) {
      if (store.selectedId !== null || store.listView !== null || reducedRef.current) arrival.current = 1;
      else {
        if (store.sceneReady) arrival.current = Math.min(1, arrival.current + dt / ARRIVAL_S);
        const left = Math.pow(1 - arrival.current, 3.2);
        viewDir(Math.atan2(DIR.x, DIR.z) + ARRIVAL_TURN * left, Math.acos(DIR.y) + (POLAR_MAX - Math.acos(DIR.y)) * left, _off);
        cam.position.copy(t).addScaledVector(_off, DIST);
        cam.zoom = fit * (1 - (1 - ARRIVAL_ZOOM) * left);
        cam.lookAt(t);
        cam.updateProjectionMatrix();
      }
    }

    const z = zoomGoal.current;
    if (z.to) {
      if (z.at !== cam.zoom || gliding.current) z.to = 0; // a pinch or a glide took over
      else {
        const left = Math.log(z.to / cam.zoom);
        cam.zoom = Math.abs(left) < GLIDE_END_VIEW ? z.to : cam.zoom * Math.exp(left * (1 - Math.exp(-ZOOM_LAMBDA * dt)));
        cam.updateProjectionMatrix();
        if (cam.zoom === z.to) z.to = 0;
        z.at = cam.zoom;
      }
    }

    if (f.follow && store.selectedId !== null) {
      // ── About Me: follow the owner's character with a critically damped spring (no overshoot, eased start). ──
      const fl = follow.current;
      if (!fl.active) {
        // Start from whatever is in the middle of the free area right now, so the fly-in never jumps.
        screenShift(f, cam, t, cam.zoom, _goal);
        fl.pos.set(t.x - _goal.x, t.y, t.z - _goal.y);
        fl.vel.copy(glide.current.vel);
        glide.current.vel.set(0, 0, 0);
        fl.entry = 1;
        fl.active = true;
        fl.check = 0;
        fl.retry = 0;
        fl.cooldown = 0;
        fl.partial = 0;
        fl.homeSet = false;
        fl.homeOk = 0;
        fl.orbiting = false;
        fl.vAz = fl.vPolar = 0;
        fl.lead.set(0, 0);
      }
      // Lead a little ahead of him while he walks; the lead itself swings round slowly when he changes direction.
      const p = residentPose;
      const leadK = reducedRef.current ? 1 : 1 - Math.exp(-LEAD_LAMBDA * dt);
      fl.lead.x += (Math.sin(p.yaw) * LEAD * p.walk - fl.lead.x) * leadK;
      fl.lead.y += (Math.cos(p.yaw) * LEAD * p.walk - fl.lead.y) * leadK;
      const goal = residentGoal(store.selectedId, fl.lead, _resident);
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
        // Fly-in: push the zoom in gently; user input resumes once it is over. The spring goes on tracking him, always a
        // little behind while he walks, so its distance says nothing about being done.
        glideView(cam, t, f.zoom, ENTRY_ZOOM_OMEGA, dt);
        if (fl.entry === 0 && Math.abs(cam.zoom - f.zoom) < f.zoom * 0.002) {
          gliding.current = false;
          glide.current.view.set(0, 0, 0);
          controls.enabled = true;
        }
      }
      // The target depends on the live zoom and azimuth, so orbiting / zooming keeps him in place.
      const g = desiredTarget(f, cam, t, cam.zoom, _goal);
      moveTo(cam, t, g.x, g.y, f.ty);
      cam.lookAt(t);
    } else if (gliding.current) {
      const { vel, view } = glide.current;
      glideView(cam, t, f.zoom, GLIDE_OMEGA, dt);
      // The goal depends on the live zoom (shift in px → world units), so it is recomputed every frame.
      const g = desiredTarget(f, cam, t, cam.zoom, _goal);
      _aim.set(g.x, f.ty, g.y);
      springTo(_next.copy(t), vel, _aim, GLIDE_OMEGA, dt);
      moveTo(cam, t, _next.x, _next.z, _next.y);
      if (
        t.distanceTo(_aim) * cam.zoom < GLIDE_END_PX &&
        vel.length() * cam.zoom < GLIDE_END_PX * GLIDE_OMEGA &&
        _view.distanceTo(_viewGoal) < GLIDE_END_VIEW &&
        view.length() < GLIDE_END_VIEW * GLIDE_OMEGA
      ) {
        cam.zoom = f.zoom;
        cam.updateProjectionMatrix();
        if (resetting.current) cam.position.copy(t).add(OFFSET);
        desiredTarget(f, cam, t, cam.zoom, _goal);
        moveTo(cam, t, _goal.x, _goal.y, f.ty);
        vel.set(0, 0, 0);
        view.set(0, 0, 0);
        resetting.current = false;
        gliding.current = false;
        controls.enabled = true;
      }
      cam.lookAt(t); // the controls only turn the camera while they are enabled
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
      arrival.current < 1 ||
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
      // A slow arc keeps the front of the landmarks legible while idle.
      const stepTime = smoothstep01(ramp.current) * dt;
      driftTime.current += stepTime;
      controls.autoRotateSpeed = AUTO_ROTATE_SPEED * Math.cos(driftTime.current * 0.105) * stepTime * 60;
    }
    cam.updateMatrixWorld();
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
