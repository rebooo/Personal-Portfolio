import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SURFACE_MAX, VOXEL, worldBox } from '../../data/loadChunks';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { motionScale, sceneDt, smoothstep01 } from './motion';
import { mulberry32 } from './voxel';

/** Fraction of the travel length over which a cloud fades in (after wrapping) and out (before wrapping). */
const FADE_FRAC = 0.15;
// One wind direction for every cloud (unit vector in xz).
const WIND_X = Math.SQRT1_2;
const WIND_Z = -Math.SQRT1_2;
// Perpendicular (cross-wind) axis.
const SIDE_X = Math.SQRT1_2;
const SIDE_Z = Math.SQRT1_2;
/** Highest solid thing the islands build (clouds in the near band stay above it). */
const SURFACE_TOP = SURFACE_MAX * VOXEL;
/** Far clouds are pushed this far along the camera's view direction: same screen position (orthographic), always behind the islands. */
const FAR_PUSH = 80;

interface BandCfg {
  count: number;
  /** [min, max] altitude. */
  y: [number, number];
  /** Wind speed range (units/s). */
  speed: [number, number];
  /** Cloud scale range (size small → large). */
  scale: [number, number];
  /** Cross-wind spread as a multiple of the world radius. */
  spread: number;
  opacity: number;
  veil: number;
  day: THREE.Color;
  night: THREE.Color;
  /** Extra travel length beyond the world radius. */
  reach: number;
  push: boolean;
}

const FAR: BandCfg = {
  count: 7,
  y: [13.5, 18],
  speed: [0.08, 0.15],
  scale: [0.55, 1.0],
  spread: 1.45,
  opacity: 0.55,
  veil: 0.5,
  day: new THREE.Color('#c9dcf3'),
  night: new THREE.Color('#4a5a84'),
  reach: 16,
  push: true,
};
const NEAR: BandCfg = {
  count: 6,
  y: [SURFACE_TOP + 1.0, SURFACE_TOP + 3.2],
  speed: [0.25, 0.45],
  scale: [0.8, 1.4],
  spread: 1.1,
  opacity: 0.9,
  veil: 0.1,
  day: new THREE.Color('#ffffff'),
  night: new THREE.Color('#7f8fb6'),
  reach: 9,
  push: false,
};

interface Block {
  ox: number;
  oy: number;
  oz: number;
  sx: number;
  sy: number;
  sz: number;
}

interface Cloud {
  blocks: Block[];
  /** First instance index of this cloud within its band. */
  first: number;
  u: number;
  v: number;
  y: number;
  speed: number;
  scale: number;
}

/** 2–3 stacked tiers: a broad flat base of several lobes, a smaller middle tier, an occasional top puff. */
function buildBlocks(rng: () => number): Block[] {
  const w = 1.8 + rng() * 1.5;
  const d = 1.0 + rng() * 0.8;
  const out: Block[] = [{ ox: 0, oy: 0, oz: 0, sx: w, sy: 0.32, sz: d }];
  const lobes = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < lobes; i++) {
    out.push({
      ox: (rng() - 0.5) * w * 1.15,
      oy: (rng() - 0.5) * 0.06,
      oz: (rng() - 0.5) * d * 0.9,
      sx: w * (0.3 + rng() * 0.25),
      sy: 0.3,
      sz: d * (0.5 + rng() * 0.4),
    });
  }
  const mid = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < mid; i++) {
    out.push({ ox: (rng() - 0.5) * w * 0.55, oy: 0.3, oz: (rng() - 0.5) * d * 0.4, sx: w * (0.28 + rng() * 0.2), sy: 0.3, sz: d * (0.45 + rng() * 0.25) });
  }
  if (rng() < 0.65) out.push({ ox: (rng() - 0.5) * w * 0.3, oy: 0.58, oz: (rng() - 0.5) * d * 0.2, sx: w * 0.2, sy: 0.28, sz: d * 0.32 });
  return out;
}

function makeBand(cfg: BandCfg, rng: () => number, radius: number) {
  const limit = radius + cfg.reach;
  const clouds: Cloud[] = [];
  let first = 0;
  for (let n = 0; n < cfg.count; n++) {
    const blocks = buildBlocks(rng);
    clouds.push({
      blocks,
      first,
      // Start spread over the middle of the travel so every cloud is visible on load.
      u: -limit * 0.7 + ((n + rng() * 0.5) / cfg.count) * limit * 1.4,
      v: (rng() - 0.5) * radius * 2 * cfg.spread,
      y: cfg.y[0] + rng() * (cfg.y[1] - cfg.y[0]),
      speed: cfg.speed[0] + rng() * (cfg.speed[1] - cfg.speed[0]),
      scale: cfg.scale[0] + rng() * (cfg.scale[1] - cfg.scale[0]),
    });
    first += blocks.length;
  }
  return { clouds, total: first, limit };
}

/** Per-instance opacity: adds an `aFade` instanced attribute multiplied into the alpha. */
function cloudMaterial(cfg: BandCfg): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    flatShading: true,
    transparent: true,
    opacity: cfg.opacity,
    emissive: '#ffffff',
    emissiveIntensity: 0.25,
    roughness: 1,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFade;');
  };
  return m;
}

const _dir = new THREE.Vector3();

/**
 * Two bands of blocky multi-tier clouds drifting along one wind direction. FAR: high, small, slow, blue-tinted and
 * translucent – pushed behind the islands along the view ray (the camera is orthographic, so depth is sold with
 * speed, tint, opacity and size). NEAR: lower, bigger, faster, kept above the tallest surface. Each band is ONE
 * instanced mesh with per-instance opacity (edge fade, focus veil). Clouds wrap seamlessly (opacity is 0 at both ends).
 */
export function Clouds() {
  const nearMesh = useRef<THREE.InstancedMesh>(null);
  const farMesh = useRef<THREE.InstancedMesh>(null);
  const veil = useRef(1);

  const radius = Math.hypot(worldBox.width, worldBox.depth) / 2;
  const bands = useMemo(() => {
    const rng = mulberry32(2024);
    return { far: makeBand(FAR, rng, radius), near: makeBand(NEAR, rng, radius) };
  }, [radius]);
  const farMat = useMemo(() => cloudMaterial(FAR), []);
  const nearMat = useMemo(() => cloudMaterial(NEAR), []);
  const geos = useMemo(() => {
    const mk = (n: number) => {
      const g = new THREE.BoxGeometry(1, 1, 1);
      g.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
      return g;
    };
    return { far: mk(bands.far.total), near: mk(bands.near.total) };
  }, [bands]);

  useEffect(
    () => () => {
      farMat.dispose();
      nearMat.dispose();
      geos.far.dispose();
      geos.near.dispose();
    },
    [farMat, nearMat, geos],
  );

  const writeBand = (
    mesh: THREE.InstancedMesh | null,
    band: ReturnType<typeof makeBand>,
    cfg: BandCfg,
    geo: THREE.BufferGeometry,
    camDir: THREE.Vector3 | null,
    veilK: number,
    advance: number,
  ) => {
    if (!mesh) return;
    const e = mesh.instanceMatrix.array as Float32Array;
    const fade = geo.getAttribute('aFade') as THREE.InstancedBufferAttribute;
    for (let n = 0; n < band.clouds.length; n++) {
      const c = band.clouds[n];
      if (advance > 0) {
        c.u += c.speed * advance;
        if (c.u > band.limit) c.u -= 2 * band.limit; // wrap (invisible: opacity is 0 at both edges)
      }
      const t = (c.u + band.limit) / (2 * band.limit); // 0..1 along the travel
      const f = smoothstep01(Math.min(t, 1 - t) / FADE_FRAC) * veilK;
      let px = worldBox.cx + c.u * WIND_X + c.v * SIDE_X;
      let py = c.y;
      let pz = worldBox.cz + c.u * WIND_Z + c.v * SIDE_Z;
      if (camDir) {
        px += camDir.x * FAR_PUSH;
        py += camDir.y * FAR_PUSH;
        pz += camDir.z * FAR_PUSH;
      }
      const on = f * cfg.opacity > 0.004;
      for (let b = 0; b < c.blocks.length; b++) {
        const bl = c.blocks[b];
        const o = (c.first + b) * 16;
        const k = on ? c.scale : 0;
        e[o] = bl.sx * k;
        e[o + 5] = bl.sy * k;
        e[o + 10] = bl.sz * k;
        e[o + 12] = px + bl.ox * c.scale;
        e[o + 13] = py + bl.oy * c.scale;
        e[o + 14] = pz + bl.oz * c.scale;
        e[o + 15] = 1;
        fade.array[c.first + b] = f;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
  };

  useLayoutEffect(() => {
    const cam = { dir: _dir.set(-1, -0.9, -1).normalize() };
    writeBand(nearMesh.current, bands.near, NEAR, geos.near, null, 1, 0);
    writeBand(farMesh.current, bands.far, FAR, geos.far, cam.dir, 1, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bands, geos]);

  useFrame((state, rawDt) => {
    const n = nightFactor.current;
    const advance = sceneDt.current * motionScale.current;
    const focused = useWorldStore.getState().selectedId !== null;
    veil.current = THREE.MathUtils.damp(veil.current, focused ? 0 : 1, 5, Math.min(rawDt, 0.1));
    const k = veil.current;
    nearMat.color.copy(NEAR.day).lerp(NEAR.night, n);
    farMat.color.copy(FAR.day).lerp(FAR.night, n);
    state.camera.getWorldDirection(_dir);
    writeBand(nearMesh.current, bands.near, NEAR, geos.near, null, THREE.MathUtils.lerp(NEAR.veil, 1, k), advance);
    writeBand(farMesh.current, bands.far, FAR, geos.far, _dir, THREE.MathUtils.lerp(FAR.veil, 1, k), advance);
  });

  return (
    <>
      <instancedMesh
        ref={farMesh}
        args={[geos.far, farMat, bands.far.total]}
        frustumCulled={false}
        raycast={() => null}
        renderOrder={1}
      />
      <instancedMesh
        ref={nearMesh}
        args={[geos.near, nearMat, bands.near.total]}
        frustumCulled={false}
        raycast={() => null}
        renderOrder={2}
      />
    </>
  );
}
