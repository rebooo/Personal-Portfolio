import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../state/useWorldStore';
import { boxesGeometry } from './mesher';
import { motionScale, sceneDt, sceneTime, smoothstep01 } from './motion';
import { skyLayers } from './skyLayers';
import { mulberry32, type DecorBox } from './voxel';

const FLAP_HZ = 1.7;
const FLAP_AMP = 0.6; // rad
const BIRD_DAY = new THREE.Color('#ffffff');
const BIRD_NIGHT = new THREE.Color('#8f9cd6');

/** A loop a bird follows: wide circle or figure-8 (lemniscate of Bernoulli). */
interface Loop {
  kind: 'circle' | 'eight';
  /** Radius / half-width. */
  r: number;
  y: number;
  /** Angular speed (rad/s), signed = direction. */
  omega: number;
  cx: number;
  cz: number;
  /** Rotation of the figure-8 about the vertical axis. */
  rot: number;
}

interface Bird {
  loop: number;
  theta0: number;
  /** Lateral / vertical offset from the loop's centre line (so paired birds don't overlap). */
  off: [number, number];
  scale: number;
  flapPhase: number;
  /** Glide schedule: every `period` seconds the wings go level for `glide` seconds. */
  period: number;
  glide: number;
  glideOff: number;
  bobPhase: number;
}

// Bird local frame: forward +z, up +y, wings along ±x. All dimensions in world units (before `scale`).
const WING_HINGE: [number, number] = [0.1, 0.05];
const BODY: DecorBox[] = [
  { p: [0, 0, 0], s: [0.15, 0.14, 0.38], c: 0xfffaf0 },
  { p: [0, 0.045, 0.23], s: [0.12, 0.12, 0.13], c: 0xfffaf0 },
  { p: [0, 0.03, 0.33], s: [0.045, 0.04, 0.1], c: 0xffa53a },
  { p: [0, 0.01, -0.25], s: [0.12, 0.03, 0.16], c: 0xe6e2ee },
];
/** Gulls: long narrow wings in three swept panels, slate at the tips. */
const wing = (s: 1 | -1): DecorBox[] => [
  { p: [s * (WING_HINGE[0] + 0.14), WING_HINGE[1], 0.03], s: [0.3, 0.035, 0.18], c: 0xd5d8e8 },
  { p: [s * (WING_HINGE[0] + 0.4), WING_HINGE[1] + 0.01, 0], s: [0.24, 0.03, 0.14], c: 0xc3c8de },
  { p: [s * (WING_HINGE[0] + 0.6), WING_HINGE[1] + 0.01, -0.05], s: [0.18, 0.026, 0.09], c: 0x565d7c },
];

function buildGeometry(count: number): THREE.BufferGeometry {
  const parts = [boxesGeometry(BODY)!, boxesGeometry(wing(1))!, boxesGeometry(wing(-1))!];
  const merged = new THREE.BufferGeometry();
  const attrs = ['position', 'normal', 'color'] as const;
  for (const a of attrs) {
    const arrays = parts.map((p) => p.getAttribute(a).array as Float32Array);
    const total = arrays.reduce((s, x) => s + x.length, 0);
    const out = new Float32Array(total);
    let o = 0;
    for (const x of arrays) {
      out.set(x, o);
      o += x.length;
    }
    merged.setAttribute(a, new THREE.BufferAttribute(out, 3));
  }
  const part = new Float32Array(parts.reduce((s, p) => s + p.getAttribute('position').count, 0));
  let o = 0;
  const idx: number[] = [];
  let vOff = 0;
  parts.forEach((p, i) => {
    const n = p.getAttribute('position').count;
    part.fill(i, o, o + n);
    o += n;
    const index = p.getIndex()!;
    for (let k = 0; k < index.count; k++) idx.push(index.getX(k) + vOff);
    vOff += n;
    p.dispose();
  });
  merged.setIndex(idx);
  merged.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  merged.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  return merged;
}

function buildMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute float aFlap;')
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        {
          float s = aPart > 1.5 ? -1.0 : 1.0;
          float a = aPart > 0.5 ? aFlap * s : 0.0;
          float c = cos(a), sn = sin(a);
          objectNormal = vec3(objectNormal.x * c - objectNormal.y * sn, objectNormal.x * sn + objectNormal.y * c, objectNormal.z);
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aPart > 0.5) {
          float s = aPart > 1.5 ? -1.0 : 1.0;
          float a = aFlap * s;
          vec2 hinge = vec2(s * ${WING_HINGE[0].toFixed(3)}, ${WING_HINGE[1].toFixed(3)});
          vec2 r = transformed.xy - hinge;
          float c = cos(a), sn = sin(a);
          transformed.xy = hinge + vec2(r.x * c - r.y * sn, r.x * sn + r.y * c);
        }`,
      );
  };
  return m;
}

/** Path position (world) and unit heading (xz) of a loop at angle `th`. */
function samplePath(l: Loop, th: number, out: { x: number; z: number }) {
  if (l.kind === 'circle') {
    out.x = l.cx + l.r * Math.cos(th);
    out.z = l.cz + l.r * Math.sin(th);
    return;
  }
  const s = Math.sin(th);
  const d = 1 + s * s;
  const lx = (l.r * Math.cos(th)) / d;
  const lz = (l.r * 0.85 * s * Math.cos(th)) / d;
  const c = Math.cos(l.rot);
  const sn = Math.sin(l.rot);
  out.x = l.cx + lx * c + lz * sn;
  out.z = l.cz - lx * sn + lz * c;
}

const _a = { x: 0, z: 0 };
const _b = { x: 0, z: 0 };

/**
 * A small flock of 5 minimalist voxel birds (body, head + beak, two wings) in ONE instanced mesh. Wings flap about
 * the body's long axis at ~3 Hz with occasional glides; the flap angle is a per-instance attribute applied in the
 * vertex shader. They loop on wide circles / figure-8s over the archipelago (sized from the world bounds, flying
 * between the island tops and the high clouds), oriented along the path tangent and banking into turns. White gulls,
 * dimmed by moonlight. Reduced motion parks them in place with level wings.
 */
export function Birds() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const { loops, birds } = useMemo(() => {
    const rng = mulberry32(5150);
    const sky = skyLayers();
    const WORLD_R = sky.radius;
    const cx = sky.cx;
    const cz = sky.cz;
    // Above the near cloud band (its tops reach ≈ top + 4.8) and below the high one.
    const yLo = sky.birds;
    const loops: Loop[] = [
      { kind: 'circle', r: WORLD_R * 1.12 + 3, y: yLo + 1.2, omega: 3.1 / (WORLD_R * 1.12 + 3), cx, cz, rot: 0 },
      { kind: 'eight', r: WORLD_R * 1.05 + 2, y: yLo + 2.4, omega: 0.27, cx, cz, rot: Math.PI / 4 },
      { kind: 'circle', r: WORLD_R * 0.7 + 2, y: yLo + 0.4, omega: -2.6 / (WORLD_R * 0.7 + 2), cx: cx + 1.5, cz: cz - 1.5, rot: 0 },
    ];
    const mk = (loop: number, theta0: number, off: [number, number]): Bird => ({
      loop,
      theta0,
      off,
      scale: 0.95 + rng() * 0.3,
      flapPhase: rng() * Math.PI * 2,
      period: 7 + rng() * 5,
      glide: 3.5 + rng() * 2,
      glideOff: rng() * 12,
      bobPhase: rng() * Math.PI * 2,
    });
    return {
      loops,
      birds: [
        mk(0, 0.3, [0, 0]),
        mk(0, 0.62, [0.9, 0.5]),
        mk(1, 0.2, [0, 0]),
        mk(1, 0.55, [0.7, -0.4]),
        mk(2, 2.0, [0, 0]),
      ],
    };
  }, []);

  const geometry = useMemo(() => buildGeometry(birds.length), [birds.length]);
  const material = useMemo(buildMaterial, []);
  const state = useMemo(
    () => ({ yaw: new Float32Array(birds.length), bank: new Float32Array(birds.length), init: false }),
    [birds.length],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const write = (dt: number) => {
    const m = mesh.current;
    if (!m) return;
    const t = sceneTime.current;
    const ms = motionScale.current;
    const flapAttr = geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const l = loops[b.loop];
      const th = b.theta0 + l.omega * t;
      samplePath(l, th, _a);
      samplePath(l, th + Math.sign(l.omega) * 0.02, _b);
      const yaw = Math.atan2(_b.x - _a.x, _b.z - _a.z);
      // Bank into the turn: smoothed yaw rate.
      let dyaw = yaw - state.yaw[i];
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      const rate = state.init && dt > 0 ? dyaw / dt : 0;
      state.yaw[i] = yaw;
      const wantBank = THREE.MathUtils.clamp(rate * 0.9, -0.5, 0.5);
      state.bank[i] += (wantBank - state.bank[i]) * (1 - Math.exp(-3 * dt));

      // Offset perpendicular to the heading so paired birds fly side by side.
      const sx = Math.cos(yaw);
      const sz = -Math.sin(yaw);
      const bob = ms * 0.22 * Math.sin(t * 0.8 + b.bobPhase);
      dummy.position.set(_a.x + sx * b.off[0], l.y + b.off[1] + bob, _a.z + sz * b.off[0]);
      dummy.rotation.set(0, yaw, state.bank[i], 'YXZ');
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);

      // Flap ~3 Hz with a glide window every `period` s (wings level).
      const into = ((t + b.glideOff) % b.period) - (b.period - b.glide);
      const glide = into > 0 ? smoothstep01(into / 0.4) * smoothstep01((b.glide - into) / 0.4) : 0;
      flapAttr.array[i] = ms * ((1 - glide) * FLAP_AMP * Math.sin(Math.PI * 2 * FLAP_HZ * t + b.flapPhase) + glide * 0.1);
    }
    state.init = true;
    m.instanceMatrix.needsUpdate = true;
    flapAttr.needsUpdate = true;
  };

  useEffect(() => {
    write(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [birds, loops]);

  useFrame(() => {
    material.color.copy(BIRD_DAY).lerp(BIRD_NIGHT, nightFactor.current);
    write(sceneDt.current);
  });

  return <instancedMesh ref={mesh} args={[geometry, material, birds.length]} frustumCulled={false} raycast={() => null} />;
}
