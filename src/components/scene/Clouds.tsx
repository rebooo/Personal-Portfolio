import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { MIN_FACTOR, cameraFit } from './CameraRig';
import { smoothstep01 } from './motion';
import { skyLayers } from './skyLayers';
import { mulberry32, type Rng } from './voxel';

// Keep the original seeded layout in its diagonal coordinate system.
const DIAGONAL = Math.SQRT1_2;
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
  /** Horizontal scale range of the unit shape. */
  scale: [number, number];
  /** Vertical scale range. */
  thick: [number, number];
  /** Half extent (world units) of the seeded placement area. */
  half: number;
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
      scale: [3.2, 5.0],
      thick: [0.9, 1.5],
      half: R * 3.75,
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
      fade: 0.12,
      seed: 4101,
      order: 0,
    },
    {
      name: 'near',
      count: 12,
      y: s.near,
      scale: [0.8, 1.25],
      thick: [0.9, 1.1],
      half: R * 1.35 + 4,
      opacity: 0.82,
      veil: 0.1,
      day: new THREE.Color('#ffffff'),
      night: new THREE.Color('#7f8fb6'),
      haze: new THREE.Color('#ffffff'),
      hazeAmount: 0,
      cell: 0.8,
      size: [6, 4],
      tiers: 3,
      tierH: 0.62,
      fade: 0.15,
      seed: 4102,
      order: 2,
    },
    {
      name: 'high',
      count: 12,
      y: s.high,
      scale: [2.6, 4.2],
      thick: [0.8, 1.3],
      half: R * 3.75,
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
  float l = 0.52 + 0.48 * clamp(dot(normalize(vN), uSun) * 0.75 + 0.25, 0.0, 1.0);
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

function makeBand(cfg: BandCfg) {
  const shapeRng = mulberry32(cfg.seed);
  const geos = Array.from({ length: VARIANTS }, () => cloudShape(shapeRng, cfg));
  const sky = skyLayers();
  const counts = Array<number>(VARIANTS).fill(0);
  const capacity = Math.ceil(cfg.count / VARIANTS) + 2;
  const clouds = Array.from({ length: cfg.count }, (_, n) => {
    const rng = mulberry32(cfg.seed * 131 + n * 7919);
    let variant = Math.floor(rng() * VARIANTS);
    while (counts[variant] === capacity) variant = (variant + 1) % VARIANTS;
    const slot = counts[variant]++;
    const t = (n + 0.5) / cfg.count;
    const u = (t * 2 - 1) * cfg.half;
    const v = (rng() * 2 - 1) * cfg.half;
    const y = THREE.MathUtils.lerp(...cfg.y, rng());
    rng(); // Skip the former speed sample to preserve the authored scale, yaw and tint.
    const scale = THREE.MathUtils.lerp(...cfg.scale, rng());
    const stretch = 0.8 + rng() * 0.5;
    const height = THREE.MathUtils.lerp(...cfg.thick, rng());
    const yaw = Math.floor(rng() * 2) * Math.PI / 2;
    const x = sky.cx + (u + v) * DIAGONAL;
    const z = sky.cz + (v - u) * DIAGONAL;
    const matrix = new THREE.Matrix4().makeRotationY(yaw)
      .scale(new THREE.Vector3(scale * stretch, height, scale / stretch)).setPosition(x, y, z);
    const tint = rng() * (0.55 + 0.45 * Math.min(1, Math.abs(v) / cfg.half + (cfg.name === 'low' ? 0.5 : 0)));
    return { variant, slot, matrix, x, y, z, tint, th: rng() * 0.6, edge: smoothstep01(Math.min(t, 1 - t) / cfg.fade) };
  });
  const fades = counts.map(count => new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  const tints = counts.map(count => new Float32Array(count));
  for (const c of clouds) tints[c.variant][c.slot] = c.tint;
  geos.forEach((g, i) => {
    g.setAttribute('aFade', fades[i]);
    g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints[i], 1));
  });
  return { cfg, clouds, counts, geos, fades, material: cloudMaterial(cfg) };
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
    all.forEach((band, bi) => {
      for (const c of band.clouds) meshes.current[bi][c.variant]?.setMatrixAt(c.slot, c.matrix);
      meshes.current[bi].forEach(mesh => { if (mesh) mesh.instanceMatrix.needsUpdate = true; });
    });
  }, [all]);

  useFrame((state, rawDt) => {
    const focused = useWorldStore.getState().selectedId !== null;
    veil.current = THREE.MathUtils.damp(veil.current, focused ? 0 : 1, 5, Math.min(rawDt, 0.1));
    const zoomRatio = (state.camera as THREE.OrthographicCamera).zoom / Math.max(1e-3, cameraFit.current);
    const dir = state.camera.getWorldDirection(_viewDir).negate();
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
        let f = c.edge * k;
        if (cfg.name === 'near') f *= smoothstep01((density - c.th) / 0.2 + 0.5);
        if (cfg.name !== 'low' && dir.y > 0.05) {
          // Trace the cloud back along the view ray to the island plane; thin it out while it covers the archipelago.
          const s = (c.y - sky.top) / dir.y + 1.5 / dir.y;
          const d = Math.hypot(c.x - dir.x * s - cx, c.z - dir.z * s - cz);
          f *= OCCLUDE_MIN + (1 - OCCLUDE_MIN) * smoothstep01((d - sky.radius * 0.75) / (sky.radius * 0.6));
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
