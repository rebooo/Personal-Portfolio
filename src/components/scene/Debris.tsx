import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { VOXEL, chunkOrigin, chunks } from '../../data/loadChunks';
import { nightFactor } from '../../state/useWorldStore';
import { motionScale, sceneDt, sceneTime } from './motion';
import { generateChunk } from './biomes';
import { mulberry32 } from './voxel';

const DEBRIS_COLORS = [0x534c70, 0x6a5870, 0x3c3a57, 0x976c58, 0x584367];
/** Debris per chunk, gathered around its underside tips. */
const DEBRIS_PER_CHUNK = 4;
/** Sparse: the rising embers (LavaEmbers) carry most of the lava life; these are only the slow drips. */
const EMBER_COUNT = 6;
const BOB_AMP = 0.18;

interface Bit {
  x: number;
  y: number;
  z: number;
  size: number;
  /** Bob angular speed (rad/s) – independent per bit. */
  speed: number;
  phase: number;
  /** Fixed random tumble axis (unit) and angular speed (rad/s, signed). */
  axis: THREE.Vector3;
  tumble: number;
  angle0: number;
}

/** A handful of tiny cubes per chunk bobbing and slowly tumbling around the tip of its tapered underside. */
function FloatingDebris() {
  const ref = useRef<THREE.InstancedMesh>(null);
  // Reused for every instance of every frame – no per-frame allocations.
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const lastScale = useRef(-1);

  const bits = useMemo<Bit[]>(() => {
    const rng = mulberry32(99);
    const out: Bit[] = [];
    for (const c of chunks) {
      const [ox, oy, oz] = chunkOrigin(c);
      const tips = generateChunk(c).tips;
      if (tips.length === 0) continue;
      for (let n = 0; n < DEBRIS_PER_CHUNK; n++) {
        const tip = tips[Math.floor(rng() * Math.min(tips.length, 5))];
        out.push({
          x: ox + tip[0] + (rng() - 0.5) * 3.2,
          y: oy + tip[1] - 0.35 - rng() * 1.55,
          z: oz + tip[2] + (rng() - 0.5) * 3.2,
          size: (0.1 + rng() * 0.2) * VOXEL * 2,
          speed: 0.35 + rng() * 0.55,
          phase: rng() * Math.PI * 2,
          axis: new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(),
          tumble: (0.1 + rng() * 0.25) * (rng() < 0.5 ? -1 : 1),
          angle0: rng() * Math.PI * 2,
        });
      }
    }
    return out;
  }, []);

  const write = (t: number, ms: number) => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i];
      dummy.position.set(b.x, b.y + Math.sin(t * b.speed + b.phase) * BOB_AMP * ms, b.z);
      dummy.quaternion.setFromAxisAngle(b.axis, b.angle0 + t * b.tumble);
      dummy.scale.setScalar(b.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const color = new THREE.Color();
    bits.forEach((_, i) => mesh.setColorAt(i, color.setHex(DEBRIS_COLORS[i % DEBRIS_COLORS.length])));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    write(sceneTime.current, motionScale.current);
    lastScale.current = motionScale.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bits]);

  useFrame(() => {
    const ms = motionScale.current;
    // Settled at rest (reduced motion): nothing to update.
    if (ms === 0 && lastScale.current === 0) return;
    lastScale.current = ms;
    write(sceneTime.current, ms);
  });

  if (bits.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, bits.length]} castShadow frustumCulled={false} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial flatShading roughness={0.95} />
    </instancedMesh>
  );
}

interface Ember {
  tip: number;
  age: number;
  life: number;
  size: number;
  fall: number;
  dx: number;
  dz: number;
}

function spawnEmber(e: Ember, n: number, randomAge: boolean) {
  const r = Math.random;
  e.life = 3 + r() * 3;
  e.tip = Math.floor(r() * n);
  e.age = randomAge ? r() * e.life : 0;
  e.size = VOXEL * (0.16 + r() * 0.12);
  e.fall = 0.35 + r() * 0.35;
  e.dx = (r() - 0.5) * 0.15;
  e.dz = (r() - 0.5) * 0.15;
}

/** A few glowing cubes that slowly drip from lava tips under the island and respawn. */
function Embers() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const tips = useMemo(
    () =>
      chunks.flatMap((c) => {
        const [ox, oy, oz] = chunkOrigin(c);
        return generateChunk(c).lavaTips.map(([x, y, z]) => [ox + x, oy + y, oz + z] as const);
      }),
    [],
  );

  const embers = useMemo<Ember[]>(
    () =>
      Array.from({ length: tips.length ? EMBER_COUNT : 0 }, () => {
        const e = {} as Ember;
        spawnEmber(e, tips.length, true);
        return e;
      }),
    [tips],
  );

  const write = () => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < embers.length; i++) {
      const e = embers[i];
      const [x, y, z] = tips[e.tip];
      const t = e.age / e.life;
      dummy.position.set(x + e.dx * e.age, y - 0.15 - e.fall * e.age, z + e.dz * e.age);
      dummy.scale.setScalar(Math.max(0.0001, e.size * (1 - t * t)));
      dummy.rotation.set(e.age, e.age * 0.7, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const color = new THREE.Color('#ff9a2e');
    embers.forEach((_, i) => mesh.setColorAt(i, color));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    write();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embers]);

  useFrame(() => {
    mat.current?.color.setScalar(0.95 + 0.5 * nightFactor.current);
    const step = sceneDt.current * motionScale.current;
    if (step === 0 || embers.length === 0) return;
    for (const e of embers) {
      e.age += step;
      if (e.age >= e.life) spawnEmber(e, tips.length, false);
    }
    write();
  });

  if (embers.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, embers.length]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial ref={mat} toneMapped={false} />
    </instancedMesh>
  );
}

export function Debris() {
  return (
    <>
      <FloatingDebris />
      <Embers />
    </>
  );
}
