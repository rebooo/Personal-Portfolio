import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { MIN_FACTOR, cameraFit } from './CameraRig';
import { motionScale, sceneDt, smoothstep01 } from './motion';
import { skyLayers } from './skyLayers';
import { mulberry32, type Rng } from './voxel';

/**
 * Continuous cloud flow: three bands drift along ONE wind direction over an area much wider than the archipelago.
 *
 *  - NEAR     ~14 multi-tier voxel clouds just above the tallest island surface (focus veil, thinning when zoomed in)
 *  - HIGH     ~14 big, flat, soft clouds well above the islands
 *  - LOW      ~16 big, flat, soft clouds well below the deepest tip – the "sea of clouds" seen when zoomed out
 *
 * The two outer bands fade in with the user's zoom-out (`camera.zoom / cameraFit`): ≈ 18 % of their opacity at the fit
 * zoom, full at the minimum zoom. Each cloud spawns just past the upwind edge (fading in), drifts at its own speed,
 * fades out near the downwind edge and respawns with a fresh, seeded lateral offset / altitude / scale / shape – an
 * endless loop with no pops. Every band is drawn with one InstancedMesh per shape variant (per-instance opacity + tint
 * attributes read by a small custom shader). Reduced motion freezes the drift (the zoom fade is user-driven and stays).
 */

// One wind direction for every cloud (unit vector in xz) and its cross-wind axis.
const WIND_X = Math.SQRT1_2;
const WIND_Z = -Math.SQRT1_2;
const SIDE_X = Math.SQRT1_2;
const SIDE_Z = Math.SQRT1_2;
const SUN = new THREE.Vector3(-12, 28, 16).normalize();
const VARIANTS = 4;
/** Opacity of the outer bands at the fit zoom (fraction of their full opacity). */
const OUTER_AT_FIT = 0;
/** Zoom ratio (zoom / fit) at which the outer bands start fading in – a little below fit so the fit view stays clean. */
const OUTER_START = 0.9;
/** Near-band opacity floor while a cloud sits between the camera and the islands. */
const OCCLUDE_MIN = 0.22;
const _viewDir = new THREE.Vector3();

interface BandCfg {
  name: 'near' | 'high' | 'low';
  count: number;
  /** [min, max] cloud base altitude. */
  y: [number, number];
  /** Wind speed range (units/s). */
  speed: [number, number];
  /** Horizontal scale range of the unit shape. */
  scale: [number, number];
  /** Vertical scale range. */
  thick: [number, number];
  /** Half extent (world units) of the travel along the wind and across it. */
  half: number;
  opacity: number;
  /** Extra transparency when a chunk is focused. */
  veil: number;
  day: THREE.Color;
  night: THREE.Color;
  /** 0 = crisp voxel edges, 1 = fully feathered edges (the big outer clouds). */
  soft: number;
  /** Blue aerial tint of the far ones. */
  haze: THREE.Color;
  hazeAmount: number;
  /** Lattice resolution / footprint of the shape variants. */
  cell: number;
  size: [number, number]; // footprint cells (w, d)
  tiers: number;
  tierH: number;
  fade: number;
  seed: number;
  order: number;
}

function bands(): BandCfg[] {
  const s = skyLayers();
  const R = Math.max(s.radius, 8);
  return [
    {
      name: 'low',
      count: 22,
      y: s.low,
      speed: [0.12, 0.26],
      scale: [3.2, 5.0],
      thick: [0.9, 1.5],
      half: R * 3.75,
      opacity: 0.62,
      veil: 1,
      day: new THREE.Color('#eef4fb'),
      night: new THREE.Color('#566a9e'),
      haze: new THREE.Color('#a9c6ea'),
      hazeAmount: 0.45,
      soft: 1,
      cell: 0.85,
      size: [12, 7],
      tiers: 3,
      tierH: 0.34,
      fade: 0.12,
      seed: 4101,
      order: 0,
    },
    {
      name: 'near',
      count: 12,
      y: s.near,
      speed: [0.25, 0.45],
      scale: [0.8, 1.25],
      thick: [0.9, 1.1],
      half: R * 1.35 + 4,
      opacity: 0.82,
      veil: 0.1,
      day: new THREE.Color('#ffffff'),
      night: new THREE.Color('#7f8fb6'),
      haze: new THREE.Color('#ffffff'),
      hazeAmount: 0,
      soft: 0,
      cell: 0.8,
      size: [6, 4],
      tiers: 3,
      tierH: 0.42,
      fade: 0.15,
      seed: 4102,
      order: 2,
    },
    {
      name: 'high',
      count: 12,
      y: s.high,
      speed: [0.3, 0.55],
      scale: [2.6, 4.2],
      thick: [0.8, 1.3],
      half: R * 3.75,
      opacity: 0.5,
      veil: 1,
      day: new THREE.Color('#f4f8fd'),
      night: new THREE.Color('#6377ab'),
      haze: new THREE.Color('#b9d0ee'),
      hazeAmount: 0.3,
      soft: 0.9,
      cell: 0.85,
      size: [12, 7],
      tiers: 2,
      tierH: 0.3,
      fade: 0.12,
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
  const blobs = 2 + Math.floor(rng() * 3) + (cfg.soft > 0 ? 1 : 0);
  const shapes: { cx: number; cz: number; rx: number; rz: number }[] = [];
  for (let b = 0; b < blobs; b++) {
    const cx = (rng() - 0.5) * W * 0.55;
    const cz = (rng() - 0.5) * D * 0.5;
    const rx = W * (0.2 + rng() * 0.2);
    const rz = D * (0.28 + rng() * 0.22);
    shapes.push({ cx, cz, rx, rz });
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
  const soft: number[] = [];
  const idx: number[] = [];
  /** Feather weight of a lattice vertex: 1 deep inside the blobs, → 0 at their rim (outer clouds only). */
  const feather = (px: number, pz: number, tier: number) => {
    if (cfg.soft <= 0) return 1;
    let w = 0;
    for (const sh of shapes) w = Math.max(w, 1 - ((px - 0.5 - sh.cx) / sh.rx) ** 2 - ((pz - 0.5 - sh.cz) / sh.rz) ** 2);
    // Upper tiers start where the blob is deep enough to hold them: feather towards THEIR rim, so every tier is soft.
    const thr = tier / (cfg.tiers * 1.05);
    const t = Math.min(1, Math.max(0, (w - thr) / (1 - thr) / 0.5));
    return 1 - cfg.soft * (1 - t * t * (3 - 2 * t));
  };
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
        soft.push(feather(px, pz, y));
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
  g.setAttribute('aSoft', new THREE.BufferAttribute(new Float32Array(soft), 1));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
  return g;
}

// ── Material ─────────────────────────────────────────────────────────────────────────────────────────────────

const VERT = /* glsl */ `
attribute float aFade;
attribute float aTint;
attribute float aSoft;
varying float vFade;
varying float vTint;
varying vec3 vN;
void main() {
  vFade = aFade * aSoft;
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
  float l = 0.62 + 0.38 * clamp(dot(normalize(vN), uSun) * 0.6 + 0.4, 0.0, 1.0);
  vec3 base = mix(uDay, uNight, uNightF);
  vec3 col = mix(base, mix(uHaze, uNight * 1.1, uNightF), vTint * uHazeAmount) * l;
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

// ── Simulation ───────────────────────────────────────────────────────────────────────────────────────────────

interface Cloud {
  rng: Rng;
  variant: number;
  /** Slot inside that variant's InstancedMesh. */
  slot: number;
  /** Where the cloud sat before its last respawn (hidden on the next write). */
  prevVariant: number;
  prevSlot: number;
  /** Position along the wind (−half … +half), across it, altitude. */
  u: number;
  v: number;
  y: number;
  speed: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  tint: number;
  /** Density threshold: thins out the near band when zoomed far in. */
  th: number;
}

function respawn(c: Cloud, cfg: BandCfg, free: number[][], first: boolean, along: number) {
  const r = c.rng;
  if (c.slot >= 0) {
    free[c.variant].push(c.slot);
    c.prevVariant = c.variant;
    c.prevSlot = c.slot;
  }
  // Fresh shape: a random variant that still has a free slot (each variant mesh only holds a fraction of the band).
  const v0 = Math.floor(r() * VARIANTS);
  for (let q = 0; q < VARIANTS; q++) {
    const v = (v0 + q) % VARIANTS;
    if (free[v].length) {
      c.variant = v;
      c.slot = free[v].shift()!;
      break;
    }
  }
  // Spawn just past the upwind edge; at load the clouds start spread along the whole lane.
  c.u = first ? (along * 2 - 1) * cfg.half : -cfg.half;
  c.v = (r() * 2 - 1) * cfg.half;
  c.y = cfg.y[0] + r() * (cfg.y[1] - cfg.y[0]);
  c.speed = cfg.speed[0] + r() * (cfg.speed[1] - cfg.speed[0]);
  const s = cfg.scale[0] + r() * (cfg.scale[1] - cfg.scale[0]);
  const stretch = 0.8 + r() * 0.5;
  c.sx = s * stretch;
  c.sz = s / stretch;
  c.sy = cfg.thick[0] + r() * (cfg.thick[1] - cfg.thick[0]);
  c.yaw = Math.floor(r() * 2) * (Math.PI / 2);
  c.tint = r();
  c.th = r() * 0.6;
}

interface Band {
  cfg: BandCfg;
  clouds: Cloud[];
  /** Free instance slots per variant. */
  free: number[][];
  /** Instances per variant mesh. */
  cap: number;
  geos: THREE.BufferGeometry[];
  fades: THREE.InstancedBufferAttribute[];
  tints: THREE.InstancedBufferAttribute[];
  material: THREE.ShaderMaterial;
}

function makeBand(cfg: BandCfg): Band {
  const shapeRng = mulberry32(cfg.seed);
  const geos = Array.from({ length: VARIANTS }, () => cloudShape(shapeRng, cfg));
  // Each variant mesh holds ~⅓ more than its even share (clouds pick a variant that still has room), so far fewer hidden instances are drawn.
  const cap = Math.ceil(cfg.count / VARIANTS) + 2;
  const free = Array.from({ length: VARIANTS }, () => Array.from({ length: cap }, (_, i) => i));
  const fades = geos.map(() => new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
  const tints = geos.map(() => new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
  geos.forEach((g, i) => {
    g.setAttribute('aFade', fades[i]);
    g.setAttribute('aTint', tints[i]);
  });
  const clouds: Cloud[] = Array.from({ length: cfg.count }, (_, n) => {
    const c: Cloud = {
      rng: mulberry32(cfg.seed * 131 + n * 7919),
      variant: 0,
      slot: -1,
      prevVariant: -1,
      prevSlot: -1,
      u: 0,
      v: 0,
      y: 0,
      speed: 0,
      sx: 1,
      sy: 1,
      sz: 1,
      yaw: 0,
      tint: 0,
      th: 0,
    };
    respawn(c, cfg, free, true, (n + 0.5) / cfg.count);
    return c;
  });
  return { cfg, clouds, free, cap, geos, fades, tints, material: cloudMaterial(cfg) };
}

const _tmp = new Float32Array(16);

/** Writes one cloud's instance matrix (yaw · scale, translate) into a variant mesh slot. */
function writeMatrix(mesh: THREE.InstancedMesh, slot: number, px: number, py: number, pz: number, yaw: number, sx: number, sy: number, sz: number) {
  const e = mesh.instanceMatrix.array as Float32Array;
  const o = slot * 16;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  _tmp[0] = c * sx;
  _tmp[1] = 0;
  _tmp[2] = -s * sx;
  _tmp[3] = 0;
  _tmp[4] = 0;
  _tmp[5] = sy;
  _tmp[6] = 0;
  _tmp[7] = 0;
  _tmp[8] = s * sz;
  _tmp[9] = 0;
  _tmp[10] = c * sz;
  _tmp[11] = 0;
  _tmp[12] = px;
  _tmp[13] = py;
  _tmp[14] = pz;
  _tmp[15] = 1;
  for (let i = 0; i < 16; i++) e[o + i] = _tmp[i];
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

  /** Per-frame write of every cloud (matrices + per-instance opacity / tint); no allocations. */
  const write = (advance: number, veilK: number, zoomRatio: number, dir: THREE.Vector3 | null) => {
    const n = nightFactor.current;
    for (let bi = 0; bi < all.length; bi++) {
      const band = all[bi];
      const cfg = band.cfg;
      const row = meshes.current[bi];
      if (!row) continue;
      band.material.uniforms.uNightF.value = n;
      // Zoom-driven strength: outer bands fade in as the camera zooms out; the near band thins when zoomed far in.
      let k = 1;
      let density = 1;
      if (cfg.name === 'near') {
        k = THREE.MathUtils.lerp(cfg.veil, 1, veilK);
        density = THREE.MathUtils.lerp(1, 0.35, smoothstep01((zoomRatio - 1.4) / 1.8));
      } else {
        const out = smoothstep01((OUTER_START - zoomRatio) / (OUTER_START - MIN_FACTOR));
        k = OUTER_AT_FIT + (1 - OUTER_AT_FIT) * out;
      }
      const cx = sky.cx;
      const cz = sky.cz;
      for (let ci = 0; ci < band.clouds.length; ci++) {
        const c = band.clouds[ci];
        if (advance > 0) {
          c.u += c.speed * advance;
          if (c.u > cfg.half) respawn(c, cfg, band.free, false, 0); // fresh seeded lateral offset / altitude / scale / shape, upwind
        }
        const t = (c.u + cfg.half) / (2 * cfg.half);
        let f = smoothstep01(Math.min(t, 1 - t) / cfg.fade) * k;
        if (cfg.name === 'near') f *= smoothstep01((density - c.th) / 0.2 + 0.5);
        const px = cx + c.u * WIND_X + c.v * SIDE_X;
        const pz = cz + c.u * WIND_Z + c.v * SIDE_Z;
        if (cfg.name === 'near' && dir && dir.y > 0.05) {
          // Trace the cloud back along the view ray to the island plane; thin it out while it covers the archipelago.
          const s = (c.y - sky.top) / dir.y + 1.5 / dir.y;
          const d = Math.hypot(px - dir.x * s - cx, pz - dir.z * s - cz);
          f *= OCCLUDE_MIN + (1 - OCCLUDE_MIN) * smoothstep01((d - sky.radius * 0.75) / (sky.radius * 0.6));
        }
        const on = f * cfg.opacity > 0.003;
        if (c.prevVariant >= 0) {
          const old = row[c.prevVariant];
          if (old) {
            writeMatrix(old, c.prevSlot, 0, -999, 0, 0, 0, 0, 0);
            band.fades[c.prevVariant].array[c.prevSlot] = 0;
          }
          c.prevVariant = -1;
        }
        const mesh = row[c.variant];
        if (!mesh) continue;
        if (on) writeMatrix(mesh, c.slot, px, c.y, pz, c.yaw, c.sx, c.sy, c.sz);
        else writeMatrix(mesh, c.slot, px, -999, pz, 0, 0, 0, 0);
        band.fades[c.variant].array[c.slot] = f;
        band.tints[c.variant].array[c.slot] = cfg.name === 'near' ? 0 : c.tint * (0.55 + 0.45 * Math.min(1, Math.abs(c.v) / cfg.half + (cfg.name === 'low' ? 0.5 : 0)));
      }
      for (let vi = 0; vi < VARIANTS; vi++) {
        const m = row[vi];
        if (m) m.instanceMatrix.needsUpdate = true;
        band.fades[vi].needsUpdate = true;
        band.tints[vi].needsUpdate = true;
      }
    }
  };

  useLayoutEffect(() => {
    // Every instance slot starts hidden (new InstancedMeshes are filled with identity matrices).
    meshes.current.forEach((row) => row.forEach((m) => m && Array.from({ length: m.count }, (_, i) => writeMatrix(m, i, 0, -999, 0, 0, 0, 0, 0))));
    write(0, 1, 1, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);

  useFrame((state, rawDt) => {
    const advance = sceneDt.current * motionScale.current;
    const focused = useWorldStore.getState().selectedId !== null;
    veil.current = THREE.MathUtils.damp(veil.current, focused ? 0 : 1, 5, Math.min(rawDt, 0.1));
    const zoom = (state.camera as THREE.OrthographicCamera).zoom;
    state.camera.getWorldDirection(_viewDir).negate(); // points from the scene toward the camera
    write(advance, veil.current, zoom / Math.max(1e-3, cameraFit.current), _viewDir);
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
            args={[g, band.material, band.cap]}
            frustumCulled={false}
            raycast={() => null}
            renderOrder={band.cfg.order}
          />
        )),
      )}
    </>
  );
}
