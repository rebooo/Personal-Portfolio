import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { MIN_FACTOR, cameraFit } from './CameraRig';
import { motionScale, sceneDt, sceneTime, smoothstep01 } from './motion';
import { skyLayers } from './skyLayers';
import { mulberry32, type Rng } from './voxel';

/**
 * Ambient cloud stream: three bands of voxel clouds drift along one wind axis (the `u` diagonal of the seeded layout).
 * Each band's travel runs well beyond the framed view, so clouds sail in from off-screen, cross the scene and leave
 * again. Each cloud moves at its own speed (outer bands slower or faster than the near band for parallax) that also
 * swells and eases with a slow gust, and meanders a little across the wind. Only in the short ramp at each end of the
 * travel – off-screen at the usual zoom – does a cloud fade. Past the downwind end, fully transparent, it re-enters
 * upwind after a random gap with a fresh cross-wind offset, altitude, speed, gust and size, so the stream never pops
 * or repeats in lockstep. Instances are reused; only matrices and fades are rewritten each frame. Drift advances with
 * `sceneDt × motionScale`, so it is frame-rate independent and settles to a stop under reduced motion.
 */

// Wind runs along +u of the diagonal layout: x = cx + (u + v)·D, z = cz + (v − u)·D.
const DIAGONAL = Math.SQRT1_2;
const _pos = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const SUN = new THREE.Vector3(-12, 28, 16).normalize();
/** Shape variants per band (one InstancedMesh each). */
const VARIANTS = 6;
/** Opacity of the outer bands at the fit zoom (fraction of their full opacity). */
const OUTER_AT_FIT = 0;
/** Zoom ratio (zoom / fit) at which the outer bands start fading in – a little below fit so the fit view stays clean. */
const OUTER_START = 0.9;
/** Near-band opacity floor while a cloud sits between the camera and the islands. */
const OCCLUDE_MIN = 0;
const _viewDir = new THREE.Vector3();
/** Gust strength: each cloud's speed swells and eases by up to this fraction over a minute or two. */
const GUST = 0.2;

interface BandCfg {
  name: 'near' | 'high' | 'low';
  count: number;
  /** [min, max] cloud base altitude. */
  y: [number, number];
  /** Horizontal scale range of the unit shape. */
  scale: [number, number];
  /** Vertical scale range. */
  thick: [number, number];
  /** Half extent (world units) of the seeded placement area across the wind. */
  half: number;
  /** Half length (world units) of the travel along the wind; clouds wrap at ±travel while fully faded. */
  travel: number;
  /** World length of the fade at each end of the travel (kept beyond the framed view). */
  ramp: number;
  /** Drift speed range (world units / s). */
  speed: [number, number];
  /** Cross-wind meander amplitude (world units). */
  sway: number;
  /** Deep band: clouds at clearly different altitudes count as separate layers (may pass over / under each other). */
  layered: boolean;
  opacity: number;
  /** Extra transparency when a chunk is focused. */
  veil: number;
  day: THREE.Color;
  night: THREE.Color;
  /** Blue aerial tint of the far ones. */
  haze: THREE.Color;
  hazeAmount: number;
  /** Lattice resolution / footprint of the shape variants. */
  cell: number;
  size: [number, number]; // footprint cells (w, d)
  tiers: number;
  tierH: number;
  seed: number;
  order: number;
}

function bands(): BandCfg[] {
  const s = skyLayers();
  const R = Math.max(s.radius, 8);
  return [
    {
      name: 'low',
      count: 18,
      y: s.low,
      scale: [2.4, 4.3],
      thick: [0.85, 1.55],
      half: R * 3.75,
      travel: R * 4.6,
      ramp: R * 0.6,
      speed: [0.22, 0.38],
      sway: 1.4,
      layered: true,
      opacity: 0.78,
      veil: 1,
      day: new THREE.Color('#eef4fb'),
      night: new THREE.Color('#566a9e'),
      haze: new THREE.Color('#a9c6ea'),
      hazeAmount: 0.45,
      cell: 0.54,
      size: [12, 7],
      tiers: 3,
      tierH: 1.15,
      seed: 4101,
      order: 0,
    },
    {
      name: 'near',
      count: 26,
      y: s.near,
      scale: [0.75, 1.3],
      thick: [0.85, 1.15],
      half: R * 1.35 + 4,
      // Far longer than the cross-wind spread: even on an ultrawide screen the fit view ends around ±2.2 R along the
      // wind, so near clouds are fully opaque before they come into view and only fade once well out of it.
      travel: R * 3 + 9,
      ramp: 5,
      speed: [0.42, 0.68],
      sway: 0.45,
      layered: false,
      opacity: 0.56,
      veil: 0.1,
      day: new THREE.Color('#ffffff'),
      night: new THREE.Color('#7f8fb6'),
      haze: new THREE.Color('#ffffff'),
      hazeAmount: 0,
      cell: 0.8,
      size: [6, 4],
      tiers: 3,
      tierH: 0.41,
      seed: 4102,
      order: 2,
    },
    {
      name: 'high',
      count: 11,
      y: s.high,
      scale: [2.4, 4.4],
      thick: [0.75, 1.35],
      half: R * 3.75,
      travel: R * 4.6,
      ramp: R * 0.6,
      speed: [0.55, 0.82],
      sway: 1.1,
      layered: false,
      opacity: 0.64,
      veil: 1,
      day: new THREE.Color('#f4f8fd'),
      night: new THREE.Color('#6377ab'),
      haze: new THREE.Color('#b9d0ee'),
      hazeAmount: 0.3,
      cell: 0.54,
      size: [12, 7],
      tiers: 2,
      tierH: 1.15,
      seed: 4103,
      order: 3,
    },
  ];
}

// ── Shapes ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Face-culled voxel blob (union of 2–4 ellipses on a lattice, 1–`tiers` tiers high), centred on x/z, base at y = 0. */
function cloudShape(rng: Rng, cfg: BandCfg): THREE.BufferGeometry {
  const [W, D] = cfg.size;
  const hts = new Map<string, number>();
  const blobs = 2 + Math.floor(rng() * 3) + (cfg.name !== 'near' ? 1 : 0);
  for (let b = 0; b < blobs; b++) {
    const cx = (rng() - 0.5) * W * 0.55;
    const cz = (rng() - 0.5) * D * 0.5;
    const rx = W * (0.2 + rng() * 0.2);
    const rz = D * (0.28 + rng() * 0.22);
    for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const d2 = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2;
        if (d2 >= 1) continue;
        const h = 1 + Math.min(cfg.tiers - 1, Math.floor((1 - d2) * cfg.tiers * 1.05 + (rng() - 0.5) * 0.6));
        const k = `${x},${z}`;
        hts.set(k, Math.max(hts.get(k) ?? 0, h));
      }
    }
  }
  const vox = new Set<string>();
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (const [k, h] of hts) {
    const [x, z] = k.split(',').map(Number);
    for (let y = 0; y < h; y++) vox.add(`${x},${y},${z}`);
    sx += x;
    sz += z;
    n++;
  }
  const mx = sx / Math.max(1, n);
  const mz = sz / Math.max(1, n);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const dirs: [number, number, number][] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  for (const k of vox) {
    const [x, y, z] = k.split(',').map(Number);
    for (const [dx, dy, dz] of dirs) {
      if (vox.has(`${x + dx},${y + dy},${z + dz}`)) continue;
      const base = pos.length / 3;
      // Face quad: pick two in-plane axes.
      const u: [number, number, number] = dx !== 0 ? [0, 1, 0] : dy !== 0 ? [0, 0, 1] : [1, 0, 0];
      const v: [number, number, number] = dx !== 0 ? [0, 0, 1] : dy !== 0 ? [1, 0, 0] : [0, 1, 0];
      const c0 = [x + (dx > 0 ? 1 : 0), y + (dy > 0 ? 1 : 0), z + (dz > 0 ? 1 : 0)];
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const px = c0[0] + u[0] * a + v[0] * b;
        const py = c0[1] + u[1] * a + v[1] * b;
        const pz = c0[2] + u[2] * a + v[2] * b;
        pos.push((px - mx - 0.5) * cfg.cell, py * cfg.tierH, (pz - mz - 0.5) * cfg.cell);
        nor.push(dx, dy, dz);
      }
      // Winding so the face points along (dx, dy, dz): u × v = n for the chosen axes up to sign.
      const flip = (u[1] * v[2] - u[2] * v[1]) * dx + (u[2] * v[0] - u[0] * v[2]) * dy + (u[0] * v[1] - u[1] * v[0]) * dz < 0;
      if (flip) idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      else idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
  return g;
}

// ── Material ─────────────────────────────────────────────────────────────────────────────────────────────────

const VERT = /* glsl */ `
attribute float aFade;
attribute float aTint;
varying float vFade;
varying float vTint;
varying vec3 vN;
void main() {
  vFade = aFade;
  vTint = aTint;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uDay;
uniform vec3 uNight;
uniform vec3 uHaze;
uniform float uNightF;
uniform float uOpacity;
uniform float uHazeAmount;
uniform vec3 uSun;
varying float vFade;
varying float vTint;
varying vec3 vN;
void main() {
  // Soft wrapped lighting: bright tops, gently darker sides and undersides (never black).
  float l = 0.77 + 0.23 * clamp(dot(normalize(vN), uSun) * 0.75 + 0.25, 0.0, 1.0);
  vec3 base = mix(uDay, uNight, uNightF);
  vec3 col = mix(base, mix(uHaze, uNight * 1.1, uNightF), vTint * uHazeAmount) * l;
  col += (1.0 - l) * vec3(0.0, 0.27, 0.45) * (1.0 - uNightF);
  float a = uOpacity * vFade;
  if (a < 0.003) discard;
  gl_FragColor = vec4(col, a);
}
`;

function cloudMaterial(cfg: BandCfg): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uDay: { value: cfg.day.clone() },
      uNight: { value: cfg.night.clone() },
      uHaze: { value: cfg.haze.clone() },
      uNightF: { value: 0 },
      uOpacity: { value: cfg.opacity },
      uHazeAmount: { value: cfg.hazeAmount },
      uSun: { value: SUN },
    },
  });
}

interface Cloud {
  rng: Rng;
  variant: number;
  /** Slot inside that variant's InstancedMesh. */
  slot: number;
  /** Position along the wind (−travel … +travel), across it, altitude. */
  u: number;
  v: number;
  y: number;
  /** Own cruising speed, and the live (smoothed) speed after gusts and keeping its distance. */
  speed: number;
  vel: number;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
  /** Half footprint along / across the wind, and height (world units), for spacing. */
  r: number;
  h: number;
  /** Meander phase and angular frequency (rad / s). */
  phase: number;
  omega: number;
  /** Gust phase and angular frequency (rad / s). */
  gustPhase: number;
  gustOmega: number;
  /** Current world position (written each frame, read by the occlusion fade). */
  x: number;
  z: number;
  /** Density threshold: thins out the near band when zoomed far in. */
  th: number;
}

/** Blue aerial tint: stronger for clouds far off to the side (and in the low sea). */
const tintFor = (rng: Rng, v: number, cfg: BandCfg) =>
  rng() * (0.55 + 0.45 * Math.min(1, Math.abs(v) / cfg.half + (cfg.name === 'low' ? 0.5 : 0)));

/**
 * Fresh size, proportions and quarter-turn heading, so a re-entering cloud never looks like the one that left. Returns
 * its half footprint along / across the (diagonal) wind: the scaled box of its variant projected on the diagonal (the
 * same for every quarter turn), trimmed a little because the rounded blobs never fill the box corners.
 */
function reshape(rng: Rng, cfg: BandCfg, half: THREE.Vector3, quat: THREE.Quaternion, scale: THREE.Vector3): number {
  const s = THREE.MathUtils.lerp(...cfg.scale, rng());
  const stretch = 0.8 + rng() * 0.5;
  scale.set(s * stretch, THREE.MathUtils.lerp(...cfg.thick, rng()), s / stretch);
  quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.floor(rng() * 4) * Math.PI / 2);
  return (half.x * scale.x + half.z * scale.z) * DIAGONAL * 0.85;
}

/** Spacing candidates tried per placement (best of N: blue-noise-like, never a clump). */
const CANDIDATES = 12;
/** Clear distance kept between neighbours along the wind, as a fraction of their combined footprint. */
const GAP_ALONG = 0.6;
/** How quickly (u / s per unit of shortfall) a cloud closing on a slower one ahead eases off to its pace. */
const FOLLOW_GAIN = 0.08;
/** Never slower than this fraction of its own speed while keeping its distance. */
const FOLLOW_FLOOR = 0.3;
/** Speed smoothing rate (1/s): gusts and easing off never jerk. */
const VEL_LAMBDA = 0.9;

/**
 * How free the spot (u, v, y) is for a cloud of footprint r and height h: the distance to the nearest other cloud in
 * units of the spacing both need (> 1 = clear). Along the wind they need their footprints plus a gap; across it, their
 * footprints plus both meanders; in a layered band, clouds a full cloud height apart are in different layers.
 */
function clearance(clouds: readonly Cloud[], self: Cloud | null, u: number, v: number, y: number, r: number, h: number, cfg: BandCfg) {
  let best = Infinity;
  for (const o of clouds) {
    if (o === self) continue;
    const reach = r + o.r;
    const du = (o.u - u) / (reach * (1 + GAP_ALONG));
    const dv = (o.v - v) / (reach + 2 * cfg.sway);
    const dy = cfg.layered ? (o.y - y) / ((h + o.h) / 2) : 0;
    best = Math.min(best, Math.hypot(du, dv, dy));
  }
  return best;
}

/**
 * Best of CANDIDATES spots in u ∈ [u0 − du, u0], v ∈ ±half, any altitude: the one with the most room around it. If
 * even that one is crowded, the search reaches further upwind (a longer gap before the cloud enters).
 */
function placeClear(
  rng: Rng,
  clouds: readonly Cloud[],
  self: Cloud | null,
  r: number,
  h: number,
  cfg: BandCfg,
  u0: number,
  du: number,
) {
  let bu = u0;
  let bv = 0;
  let by = cfg.y[0];
  let bc = -1;
  for (let i = 0; i < CANDIDATES * 5 && (i < CANDIDATES || bc < 1); i++) {
    const u = u0 - rng() * du * (1 + Math.floor(i / CANDIDATES));
    const v = (rng() * 2 - 1) * Math.max(0, cfg.half - r * 0.5);
    const y = THREE.MathUtils.lerp(...cfg.y, rng());
    const c = clearance(clouds, self, u, v, y, r, h, cfg);
    if (c > bc) {
      bc = c;
      bu = u;
      bv = v;
      by = y;
    }
  }
  return [bu, bv, by] as const;
}

/** Unscaled half extents (x, z) and full height (y) of a shape variant. */
function extents(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return new THREE.Vector3((b.max.x - b.min.x) / 2, b.max.y - b.min.y, (b.max.z - b.min.z) / 2);
}

function makeBand(cfg: BandCfg) {
  const shapeRng = mulberry32(cfg.seed);
  const geos = Array.from({ length: VARIANTS }, () => cloudShape(shapeRng, cfg));
  const halves = geos.map(extents);
  const counts = Array<number>(VARIANTS).fill(0);
  const capacity = Math.ceil(cfg.count / VARIANTS) + 2;
  const tintOf: number[] = [];
  const clouds: Cloud[] = [];
  const spacing = (2 * cfg.travel) / cfg.count;
  for (let n = 0; n < cfg.count; n++) {
    const rng = mulberry32(cfg.seed * 131 + n * 7919);
    // Cycle through the variants (from a random start) so neighbours rarely share a shape.
    let variant = (n + cfg.seed) % VARIANTS;
    while (counts[variant] === capacity) variant = (variant + 1) % VARIANTS;
    const slot = counts[variant]++;
    const speed = THREE.MathUtils.lerp(...cfg.speed, rng());
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const r = reshape(rng, cfg, halves[variant], quat, scale);
    const h = halves[variant].y * scale.y;
    // Staggered along the wind (one per stretch of the travel, anywhere inside it) and placed across the wind where
    // there is the most room among those already placed: uneven, but never clumped.
    const [u, v, y] = placeClear(rng, clouds, null, r, h, cfg, -cfg.travel + (n + 1) * spacing, spacing);
    tintOf.push(tintFor(rng, v, cfg));
    clouds.push({
      rng,
      variant,
      slot,
      u,
      v,
      y,
      speed,
      vel: speed,
      quat,
      scale,
      r,
      h,
      phase: rng() * Math.PI * 2,
      omega: 0.025 + rng() * 0.035,
      gustPhase: rng() * Math.PI * 2,
      gustOmega: 0.05 + rng() * 0.06,
      x: 0,
      z: 0,
      th: rng() * 0.6,
    });
  }
  const fades = counts.map(count => new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  const tints = counts.map(count => new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  clouds.forEach((c, n) => { tints[c.variant].array[c.slot] = tintOf[n]; });
  geos.forEach((g, i) => {
    g.setAttribute('aFade', fades[i]);
    g.setAttribute('aTint', tints[i]);
  });
  return { cfg, clouds, counts, geos, halves, fades, tints, material: cloudMaterial(cfg) };
}

type Band = ReturnType<typeof makeBand>;

/**
 * Re-enter a cloud upwind (it is fully faded and off-screen) with fresh size, altitude, speed, gust and tint, at the
 * roomiest of several spots up to one mean spacing beyond the entry, so re-entries never stack on one another. The
 * overshoot is carried over, so the wrap is frame-rate independent.
 */
function recycle(c: Cloud, band: Band) {
  const { cfg } = band;
  const r = c.rng;
  c.r = reshape(r, cfg, band.halves[c.variant], c.quat, c.scale);
  c.h = band.halves[c.variant].y * c.scale.y;
  const spacing = (2 * cfg.travel) / cfg.count;
  [c.u, c.v, c.y] = placeClear(r, band.clouds, c, c.r, c.h, cfg, c.u - 2 * cfg.travel - c.r * GAP_ALONG, spacing);
  c.speed = THREE.MathUtils.lerp(...cfg.speed, r());
  c.gustPhase = r() * Math.PI * 2;
  band.tints[c.variant].array[c.slot] = tintFor(r, c.v, cfg);
  band.tints[c.variant].needsUpdate = true;
}

/**
 * Live speed of every cloud: its own speed swelling and easing with its gust, but when it closes on a slower cloud
 * ahead in its lane (and, in a layered band, its layer) it eases off to that cloud's pace (keeping a gap), so faster
 * clouds never pile into slower ones. Smoothed, so nothing jerks. O(n²) over a few dozen clouds.
 */
function pace(band: Band, step: number, time: number) {
  const { cfg, clouds } = band;
  for (const c of clouds) {
    const own = c.speed * (1 + GUST * Math.sin(time * c.gustOmega + c.gustPhase));
    let want = own;
    for (const o of clouds) {
      if (o === c || o.u < c.u) continue;
      const reach = c.r + o.r;
      if (Math.abs(o.v - c.v) > reach + 2 * cfg.sway) continue;
      if (cfg.layered && Math.abs(o.y - c.y) > (c.h + o.h) / 2) continue;
      const gap = o.u - c.u - reach * (1 + GAP_ALONG);
      want = Math.min(want, o.vel + gap * FOLLOW_GAIN);
    }
    c.vel = THREE.MathUtils.damp(c.vel, Math.max(want, own * FOLLOW_FLOOR), VEL_LAMBDA, step);
  }
}

/** Advance a band's drift and write every instance matrix (cheap: a few dozen clouds). */
function drift(band: Band, row: (THREE.InstancedMesh | null)[], cx: number, cz: number, step: number, time: number) {
  const { cfg } = band;
  if (step > 0) pace(band, step, time);
  for (const c of band.clouds) {
    c.u += c.vel * step;
    if (c.u > cfg.travel) recycle(c, band);
    const v = c.v + Math.sin(time * c.omega + c.phase) * cfg.sway;
    c.x = cx + (c.u + v) * DIAGONAL;
    c.z = cz + (v - c.u) * DIAGONAL;
    row[c.variant]?.setMatrixAt(c.slot, _mat.compose(_pos.set(c.x, c.y, c.z), c.quat, c.scale));
  }
  for (const mesh of row) if (mesh) mesh.instanceMatrix.needsUpdate = true;
}

export function Clouds() {
  const meshes = useRef<(THREE.InstancedMesh | null)[][]>([]);
  const veil = useRef(1);
  const sky = useMemo(skyLayers, []);
  const all = useMemo(() => bands().map(makeBand), []);

  useEffect(
    () => () => {
      for (const b of all) {
        b.geos.forEach((g) => g.dispose());
        b.material.dispose();
      }
    },
    [all],
  );

  useLayoutEffect(() => {
    all.forEach((band, bi) => drift(band, meshes.current[bi] ?? [], sky.cx, sky.cz, 0, sceneTime.current));
  }, [all, sky]);

  useFrame((state, rawDt) => {
    const focused = useWorldStore.getState().selectedId !== null;
    veil.current = THREE.MathUtils.damp(veil.current, focused ? 0 : 1, 5, Math.min(rawDt, 0.1));
    const zoomRatio = (state.camera as THREE.OrthographicCamera).zoom / Math.max(1e-3, cameraFit.current);
    const dir = state.camera.getWorldDirection(_viewDir).negate();
    const n = nightFactor.current;
    // Frame-rate independent drift that eases to a halt under reduced motion.
    const step = sceneDt.current * motionScale.current;
    const time = sceneTime.current;
    for (let bi = 0; bi < all.length; bi++) {
      const band = all[bi];
      const cfg = band.cfg;
      const row = meshes.current[bi];
      if (!row) continue;
      drift(band, row, sky.cx, sky.cz, step, time);
      band.material.uniforms.uNightF.value = n;
      // Zoom-driven strength: outer bands fade in as the camera zooms out; the near band thins when zoomed far in.
      let k = 1;
      let density = 1;
      if (cfg.name === 'near') {
        k = THREE.MathUtils.lerp(cfg.veil, 1, veil.current);
        density = THREE.MathUtils.lerp(1, 0.35, smoothstep01((zoomRatio - 1.4) / 1.8));
      } else {
        const out = smoothstep01((OUTER_START - zoomRatio) / (OUTER_START - MIN_FACTOR));
        k = OUTER_AT_FIT + (1 - OUTER_AT_FIT) * out;
      }
      const cx = sky.cx;
      const cz = sky.cz;
      for (const mesh of row) if (mesh) mesh.visible = k * cfg.opacity > 0.003;
      if (k * cfg.opacity <= 0.003) continue;
      for (const c of band.clouds) {
        // Fade in over the first and out over the last few units of the travel (beyond the view): wraps happen at
        // zero opacity, and a cloud still waiting out its re-entry gap (u < −travel) stays invisible.
        let f = smoothstep01((cfg.travel - Math.abs(c.u)) / cfg.ramp) * k;
        if (cfg.name === 'near') f *= smoothstep01((density - c.th) / 0.2 + 0.5);
        if (cfg.name !== 'low' && dir.y > 0.05) {
          // Trace the cloud back along the view ray to the island plane; thin it out while it covers the archipelago.
          const s = (c.y - sky.top) / dir.y + 1.5 / dir.y;
          const d = Math.hypot(c.x - dir.x * s - cx, c.z - dir.z * s - cz);
          f *= OCCLUDE_MIN + (1 - OCCLUDE_MIN) * smoothstep01((d - sky.radius * 1.05) / (sky.radius * 0.6));
        }
        band.fades[c.variant].array[c.slot] = f;
      }
      for (const fade of band.fades) fade.needsUpdate = true;
    }
  });

  return (
    <>
      {all.map((band, bi) =>
        band.geos.map((g, vi) => (
          <instancedMesh
            key={`${band.cfg.name}${vi}`}
            ref={(m) => {
              (meshes.current[bi] ??= [])[vi] = m;
            }}
            args={[g, band.material, band.counts[vi]]}
            frustumCulled={false}
            raycast={() => null}
            renderOrder={band.cfg.order}
          />
        )),
      )}
    </>
  );
}
