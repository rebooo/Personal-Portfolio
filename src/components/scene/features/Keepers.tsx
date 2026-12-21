import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { cubeCloudGeometry } from '../mesher';
import { motionScale, sceneTime, smoothstep01 } from '../motion';
import type { KeeperKind, Vec3 } from '../voxel';
import { Part, Person, b, emptyRig, personParts, useParts, type Rig } from './Figure';

/**
 * The neighbours. Each island is looked after by someone with one small job, done in an unhurried loop on the shared
 * scene clock (so reduced motion leaves them posed, not frozen mid-swing). Loops have different lengths and long
 * rests, so the archipelago never ticks in unison.
 */

const INK = 0x2a2438;

// ── The smith: a brass robot who works at the anvil, three blows and a breather ───────────────────────────────

const BLOWS = 3;
const BLOW_S = 0.95;
const SMITH_LOOP = 6.4;

function Smith() {
  const rig = useRef<Rig>(emptyRig());
  const parts = useParts(() => {
    const brass = 0xd9a24a;
    const iron = 0x4c5468;
    const base = personParts({ skin: brass, hair: iron, top: 0x3f8f97, trim: 0x2c6670, legs: iron, shoes: INK,
      onTorso: [b([0, 0.34, 0.066], [0.15, 0.2, 0.02], 0x7a4a35), b([0, 0.27, 0.078], [0.1, 0.05, 0.01], 0x5f3829), b([0, 0.38, -0.09], [0.13, 0.13, 0.07], iron), b([0.04, 0.48, -0.1], [0.03, 0.1, 0.03], iron)],
      onHand: [b([0, -0.2, 0.09], [0.035, 0.035, 0.24], 0x8a5a3a), b([0, -0.2, 0.22], [0.1, 0.13, 0.08], iron)],
    });
    return {
      ...base,
      // A lamp-glass visor instead of a face.
      head: [
        b([0, 0.1, 0], [0.22, 0.19, 0.2], brass), b([0, 0.205, 0], [0.16, 0.03, 0.16], iron), b([0, 0.24, 0], [0.03, 0.06, 0.03], iron),
        b([0, 0.28, 0], 0.045, 0xff7a3a), b([0, 0.11, 0.1], [0.17, 0.08, 0.02], INK), b([0.12, 0.1, 0], [0.03, 0.08, 0.08], iron), b([-0.12, 0.1, 0], [0.03, 0.08, 0.08], iron),
      ],
    };
  });
  const eyes = useRef<THREE.Mesh>(null);
  const sparks = useMemo(() => cubeCloudGeometry(12, (n) => [(n * 0.618) % 1, (n * 0.3719) % 1, (n * 0.7548) % 1, n / 12]), []);
  const sparkMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        uniforms: { uAge: { value: 2 } },
        vertexShader: /* glsl */ `
          attribute vec4 aRnd; uniform float uAge; varying float vHeat;
          void main() {
            float a = aRnd.w * 6.283 + aRnd.x;
            float t = uAge * (.8 + .5 * aRnd.y);
            vec3 p = vec3(cos(a), 0., sin(a)) * (.25 + aRnd.x * .9) * t;
            p.y = (1.1 + aRnd.z * 1.5) * t - 3.6 * t * t;
            vHeat = clamp(1. - t * 1.9, 0., 1.);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position * .045 * vHeat + p, 1.);
          }`,
        fragmentShader: /* glsl */ `varying float vHeat; void main() { gl_FragColor = vec4(mix(vec3(1.,.36,.1), vec3(1.,.95,.62), vHeat), 1.); }`,
      }),
    [],
  );
  useFrame(() => {
    const r = rig.current;
    if (!r.body || !r.armR || !r.armL || !r.head) return;
    const ms = motionScale.current;
    const t = sceneTime.current % SMITH_LOOP;
    const n = Math.floor(t / BLOW_S);
    const f = (t % BLOW_S) / BLOW_S;
    const working = n < BLOWS && ms > 0;
    // Slow lift, quick drop, a small bounce off the iron.
    const lift = working ? (f < 0.62 ? smoothstep01(f / 0.62) : 1 - smoothstep01((f - 0.62) / 0.12)) : 0;
    const bounce = working && f > 0.74 ? Math.sin(((f - 0.74) / 0.26) * Math.PI) * 0.12 : 0;
    r.armR.rotation.x = -0.75 - lift * 1.7 - bounce;
    r.armL.rotation.x = -0.55 - 0.1 * lift;
    r.body.rotation.x = 0.16 - lift * 0.2 + (working ? 0 : -0.12);
    r.body.position.y = -0.012 * (1 - lift);
    // Between rounds it holds the work up to the light.
    const rest = working ? 0 : Math.sin(Math.PI * smoothstep01((t - BLOWS * BLOW_S) / (SMITH_LOOP - BLOWS * BLOW_S)));
    r.head.rotation.x = 0.28 - rest * 0.45;
    r.head.rotation.y = rest * 0.5 * Math.sin(sceneTime.current * 0.6);
    r.armL.rotation.x -= rest * 1.1;
    sparkMat.uniforms.uAge.value = working ? (f - 0.74) * BLOW_S : 2;
    if (eyes.current) eyes.current.scale.y = sceneTime.current % 4.1 < 0.12 ? 0.15 : 1;
  });
  return (
    <>
      <Person rig={rig} parts={parts} />
      <SmithEyes eyes={eyes} />
      <mesh geometry={sparks} material={sparkMat} position={[0, 0.6, 0.5]} frustumCulled={false} raycast={() => null} />
    </>
  );
}

function SmithEyes({ eyes }: { eyes: React.RefObject<THREE.Mesh | null> }) {
  return (
    <mesh ref={eyes} position={[0, 0.56, 0.135]} raycast={() => null}>
      <boxGeometry args={[0.12, 0.035, 0.01]} />
      <meshBasicMaterial color="#8ff4e4" toneMapped={false} />
    </mesh>
  );
}

// ── The player: one more try ─────────────────────────────────────────────────────────────────────────────────

const SIZE = 1.45;
/** Heights above the stage, matched to the cabinet in `biomes/arcade.ts`: its counter top is at 0.89. */
const HIP = 0.66;
const COUNTER = 0.89;
/** The player sits facing +z; the controls are this far in front, one hand to each side. */
const REACH = 0.27;

/** On a stool, one hand on the stick and one on the buttons, and both of them really move. */
function Player() {
  const rig = useRef<Rig>(emptyRig());
  const stick = useRef<THREE.Group>(null);
  const pads = useRef<(THREE.Mesh | null)[]>([]);
  const parts = useParts(() => ({
    ...personParts({ skin: 0xc98f66, hair: 0x5a2f4a, top: 0x7a5bd0, trim: 0x5a3fa8, legs: 0x3a4a78, shoes: 0xf6ead2,
      onHead: [b([0.115, 0.11, 0], [0.035, 0.09, 0.09], 0xffc64d), b([-0.115, 0.11, 0], [0.035, 0.09, 0.09], 0xffc64d), b([0, 0.222, 0], [0.25, 0.028, 0.045], 0xffc64d)],
      onTorso: [b([0, 0.36, -0.085], [0.15, 0.17, 0.06], 0xff7a5c), b([0, 0.33, -0.12], [0.1, 0.07, 0.02], 0xffc64d)] }),
    // Sitting: thigh forward, shin down to the foot ring.
    leg: [b([0, 0, 0.06], [0.085, 0.09, 0.19], 0x3a4a78), b([0, -0.1, 0.125], [0.08, 0.16, 0.075], 0x3a4a78), b([0, -0.195, 0.14], [0.09, 0.045, 0.12], 0xf6ead2)],
    stool: [
      b([0, 0.02, 0], [0.4, 0.04, 0.4], 0x3c335c), b([0, 0.28, 0], [0.08, 0.5, 0.08], 0x8d93a8),
      b([0, 0.26, 0.15], [0.34, 0.035, 0.035], 0x8d93a8), b([0, 0.26, -0.15], [0.34, 0.035, 0.035], 0x8d93a8), b([0.155, 0.26, 0], [0.035, 0.035, 0.3], 0x8d93a8), b([-0.155, 0.26, 0], [0.035, 0.035, 0.3], 0x8d93a8),
      b([0, 0.525, 0], [0.36, 0.035, 0.36], 0xffc64d), b([0, 0.565, 0], [0.38, 0.055, 0.38], 0xf14a61),
    ],
    stick: [b([0, 0.06, 0], [0.05, 0.13, 0.05], INK), b([0, 0.15, 0], 0.11, 0xffc64d)],
  }));
  useFrame(() => {
    const r = rig.current;
    if (!r.body || !r.armR || !r.armL || !r.head || !stick.current) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    const loop = t % 11;
    const win = ms * smoothstep01((loop - 8.6) / 0.25) * (1 - smoothstep01((loop - 10.4) / 0.3));
    const play = (1 - win) * ms;
    // The stick is thrown from side to side in quick, held flicks; the left hand goes with it.
    const throwX = play * Math.tanh(3 * Math.sin(t * 2.7 + Math.sin(t * 1.3))) * 0.32;
    stick.current.rotation.z = -throwX;
    r.armL.rotation.x = -1.6 - win * 1.35;
    r.armL.rotation.z = 0.4 + throwX * 0.45 - win * 0.1;
    // The right hand drums on two buttons in bursts.
    const burst = smoothstep01(Math.sin(t * 1.9) * 2 + 1.2);
    const tap = play * burst * Math.max(0, Math.sin(t * 19));
    const which = Math.sin(t * 3.1) > 0 ? 1 : 0;
    r.armR.rotation.x = -1.52 + tap * 0.16 - win * 1.43;
    r.armR.rotation.z = -0.2 - play * which * 0.22;
    pads.current.forEach((m, i) => {
      if (m) m.position.y = COUNTER + 0.022 - (i === which ? tap * 0.022 : 0);
    });
    r.body.position.y = win * Math.abs(Math.sin(t * 8)) * 0.07;
    r.body.rotation.z = throwX * 0.22;
    r.body.rotation.x = 0.05 * play;
    r.head.rotation.z = -throwX * 0.3;
    r.head.rotation.x = 0.08 * play - win * 0.25;
    if (r.legL && r.legR) {
      r.legL.rotation.x = -win * 0.5 * Math.abs(Math.sin(t * 8));
      r.legR.rotation.x = -win * 0.5 * Math.abs(Math.cos(t * 8));
    }
  });
  return (
    <>
      <Part geometry={parts.stool} />
      <group position={[0, HIP - 0.22 * SIZE, 0]} scale={SIZE}><Person rig={rig} parts={parts} /></group>
      <group ref={stick} position={[0.32, COUNTER, REACH]}><Part geometry={parts.stick} /></group>
      {[-0.24, -0.38].map((x, i) => (
        <mesh key={x} ref={(m) => { pads.current[i] = m; }} position={[x, COUNTER + 0.022, REACH]} raycast={() => null}>
          <boxGeometry args={[0.11, 0.05, 0.11]} />
          <meshBasicMaterial color={i ? '#69e0d8' : '#ffbc69'} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

// ── The cat: mostly asleep ───────────────────────────────────────────────────────────────────────────────────

function Cat() {
  const parts = useParts(() => {
    const fur = 0xe58a3c;
    const stripe = 0xc76a2a;
    const cream = 0xffe3bd;
    return {
      body: [b([0, 0.09, 0], [0.2, 0.17, 0.32], fur), b([0, 0.176, 0.06], [0.16, 0.012, 0.035], stripe), b([0, 0.176, -0.02], [0.17, 0.012, 0.035], stripe), b([0, 0.176, -0.1], [0.14, 0.012, 0.035], stripe), b([0.05, 0.03, 0.18], [0.06, 0.05, 0.08], cream), b([-0.05, 0.03, 0.18], [0.06, 0.05, 0.08], cream)],
      head: [b([0, 0, 0.04], [0.17, 0.14, 0.14], fur), b([0, -0.035, 0.115], [0.09, 0.055, 0.02], cream), b([0, -0.018, 0.128], [0.026, 0.018, 0.01], 0xd9606a), b([0.055, 0.09, 0.03], [0.05, 0.06, 0.04], stripe), b([-0.055, 0.09, 0.03], [0.05, 0.06, 0.04], stripe), b([0.045, 0.016, 0.112], [0.04, 0.01, 0.006], INK), b([-0.045, 0.016, 0.112], [0.04, 0.01, 0.006], INK)],
      tail: [b([0, 0, -0.08], [0.05, 0.05, 0.18], fur), b([0.03, 0, -0.17], [0.09, 0.05, 0.05], stripe)],
    };
  });
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!body.current || !head.current || !tail.current) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    const loop = t % 19;
    // Now and then something is almost worth getting up for.
    const alert = ms * smoothstep01((loop - 13) / 0.5) * (1 - smoothstep01((loop - 16.5) / 1.4));
    body.current.scale.y = 1 + 0.035 * ms * Math.sin(t * 1.7);
    head.current.position.y = 0.085 + alert * 0.12;
    head.current.rotation.set(0.16 * (1 - alert), 0.55 * (1 - alert) + alert * 0.6 * Math.sin(t * 1.3), 0.22 * (1 - alert));
    tail.current.rotation.y = 0.5 + ms * (0.16 * Math.sin(t * 1.1) + alert * 0.5 * Math.sin(t * 5));
  });
  return (
    <>
      <group ref={body}><Part geometry={parts.body} /></group>
      <group ref={head} position={[0, 0.085, 0.17]}><Part geometry={parts.head} /></group>
      <group ref={tail} position={[0.05, 0.04, -0.14]}><Part geometry={parts.tail} /></group>
    </>
  );
}

// ── Ducks: a mother and two who would rather be elsewhere ─────────────────────────────────────────────────────

function Ducks({ range }: { range: number }) {
  const parts = useParts(() => ({
    big: [b([0, 0.05, 0], [0.16, 0.12, 0.26], 0xfff6e4), b([0, 0.1, -0.13], [0.09, 0.07, 0.07], 0xf0e2cc), b([0, 0.19, 0.1], [0.11, 0.13, 0.11], 0x3f8f6a), b([0, 0.12, 0.1], [0.115, 0.02, 0.115], 0xfff6e4), b([0, 0.17, 0.18], [0.07, 0.03, 0.08], 0xffa53a), b([0.056, 0.21, 0.12], [0.006, 0.025, 0.025], INK), b([-0.056, 0.21, 0.12], [0.006, 0.025, 0.025], INK)],
    small: [b([0, 0.035, 0], [0.1, 0.08, 0.13], 0xffd34d), b([0, 0.1, 0.045], [0.075, 0.075, 0.075], 0xffdf6e), b([0, 0.09, 0.095], [0.04, 0.02, 0.04], 0xff9a3a), b([0.039, 0.11, 0.055], [0.005, 0.016, 0.016], INK), b([-0.039, 0.11, 0.055], [0.005, 0.016, 0.016], INK)],
  }));
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const ms = motionScale.current;
    const t = sceneTime.current;
    refs.current.forEach((g, i) => {
      if (!g) return;
      // The mother traces a slow, uneven loop; the small ones follow a little late and a little wide.
      const at = (q: number): [number, number] => {
        const a = (q - i * 1.15) * 0.42 + 0.5 * Math.sin((q - i) * 0.17);
        const r = range * (0.8 + 0.2 * Math.sin(q * 0.31 + i * 1.3));
        return [Math.cos(a) * r, Math.sin(a) * r];
      };
      const [x, z] = at(t);
      const [nx, nz] = at(t + 0.1);
      const dip = i === 0 ? smoothstep01(((t % 14) - 12) / 0.4) * (1 - smoothstep01(((t % 14) - 13.3) / 0.4)) * ms : 0;
      g.position.set(x, 0.008 * ms * Math.sin(t * 2.4 + i * 2) - dip * 0.05, z);
      g.rotation.set(dip * 1.15, Math.atan2(nx - x, nz - z), 0.05 * ms * Math.sin(t * 1.9 + i));
    });
  });
  return [0, 1, 2].map((i) => (
    <group key={i} ref={(g) => { refs.current[i] = g; }}><Part geometry={i ? parts.small : parts.big} /></group>
  ));
}

// ── The owl: night librarian ─────────────────────────────────────────────────────────────────────────────────

function Owl() {
  const parts = useParts(() => {
    const brown = 0x8a5f48;
    const pale = 0xe9cfa8;
    return {
      body: [b([0, 0.17, 0], [0.25, 0.3, 0.2], brown), b([0, 0.16, 0.09], [0.17, 0.22, 0.04], pale), b([0, 0.2, 0.112], [0.06, 0.02, 0.006], brown), b([0, 0.13, 0.112], [0.09, 0.02, 0.006], brown), b([0.14, 0.17, -0.01], [0.04, 0.24, 0.16], 0x6e4a3a), b([-0.14, 0.17, -0.01], [0.04, 0.24, 0.16], 0x6e4a3a), b([0.05, 0.012, 0.07], [0.06, 0.03, 0.08], 0xffa53a), b([-0.05, 0.012, 0.07], [0.06, 0.03, 0.08], 0xffa53a)],
      head: [b([0, 0.09, 0], [0.27, 0.19, 0.2], brown), b([0, 0.085, 0.09], [0.24, 0.13, 0.03], pale), b([0.115, 0.21, 0], [0.05, 0.07, 0.05], 0x6e4a3a), b([-0.115, 0.21, 0], [0.05, 0.07, 0.05], 0x6e4a3a), b([0, 0.055, 0.118], [0.035, 0.05, 0.03], 0xffa53a)],
      eyes: [b([0.06, 0, 0], [0.08, 0.08, 0.01], 0xffe27a), b([-0.06, 0, 0], [0.08, 0.08, 0.01], 0xffe27a)],
      pupils: [b([0.06, 0, 0.008], [0.035, 0.045, 0.008], INK), b([-0.06, 0, 0.008], [0.035, 0.045, 0.008], INK)],
    };
  });
  const head = useRef<THREE.Group>(null);
  const eyes = useRef<THREE.Group>(null);
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), []);
  useFrame(() => {
    if (!head.current || !eyes.current) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    // Owls do not glance, they aim: hold, then swivel to the next bearing.
    const step = 3.4;
    const n = Math.floor(t / step);
    const bearing = (k: number) => [0, 1.5, 0.4, -1.2, -2.6, -0.5][((k % 6) + 6) % 6];
    head.current.rotation.y = ms * THREE.MathUtils.lerp(bearing(n - 1), bearing(n), smoothstep01(((t % step) / step) * 4.5));
    head.current.rotation.z = ms * 0.14 * Math.sin(t * 0.7);
    const n01 = nightFactor.current;
    const blink = t % 5.3 < 0.16 ? 0.1 : 1;
    eyes.current.scale.y = blink * THREE.MathUtils.lerp(0.55, 1, n01); // half asleep by day
    glow.color.setScalar(0.85 + 0.5 * n01);
  });
  return (
    <>
      <Part geometry={parts.body} />
      <group ref={head} position={[0, 0.32, 0]}>
        <Part geometry={parts.head} />
        <group ref={eyes} position={[0, 0.095, 0.11]}>
          <mesh geometry={parts.eyes} material={glow} raycast={() => null} />
          <Part geometry={parts.pupils} shadow={false} />
        </group>
      </group>
    </>
  );
}

// ── The pelican: postmaster ──────────────────────────────────────────────────────────────────────────────────

function Pelican() {
  const parts = useParts(() => {
    const white = 0xfff4e2;
    const navy = 0x2f4a78;
    return {
      body: [b([0, 0.3, -0.02], [0.27, 0.25, 0.36], white), b([0, 0.33, -0.24], [0.17, 0.13, 0.12], 0xe9dac4), b([0.145, 0.32, -0.03], [0.04, 0.18, 0.3], 0xd9cbb8), b([-0.145, 0.32, -0.03], [0.04, 0.18, 0.3], 0xd9cbb8), b([0.07, 0.1, 0], [0.04, 0.2, 0.04], 0xffa53a), b([-0.07, 0.1, 0], [0.04, 0.2, 0.04], 0xffa53a), b([0.07, 0.015, 0.04], [0.1, 0.03, 0.14], 0xffa53a), b([-0.07, 0.015, 0.04], [0.1, 0.03, 0.14], 0xffa53a), b([0, 0.33, 0.165], [0.2, 0.05, 0.03], 0xd8473f)],
      head: [b([0, 0.07, 0], [0.11, 0.22, 0.11], white), b([0, 0.22, 0.03], [0.17, 0.16, 0.18], white), b([0, 0.315, 0.02], [0.19, 0.05, 0.2], navy), b([0, 0.3, 0.13], [0.17, 0.02, 0.07], 0x1f3358), b([0, 0.325, 0.122], [0.05, 0.05, 0.012], 0xffc64d), b([0.088, 0.235, 0.07], [0.006, 0.035, 0.035], INK), b([-0.088, 0.235, 0.07], [0.006, 0.035, 0.035], INK), b([0, 0.21, 0.29], [0.1, 0.035, 0.36], 0xffb548), b([0, 0.2, 0.47], [0.06, 0.05, 0.04], 0xf08a3a)],
      jaw: [b([0, -0.03, 0.15], [0.12, 0.08, 0.3], 0xf6a05a), b([0, 0.035, 0.13], [0.19, 0.012, 0.13], 0xfffdf2, 0.08), b([0, 0.045, 0.13], [0.04, 0.006, 0.04], 0xd8473f)],
    };
  });
  const head = useRef<THREE.Group>(null);
  const jaw = useRef<THREE.Group>(null);
  const all = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!head.current || !jaw.current || !all.current) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    const loop = t % 9;
    const call = ms * smoothstep01((loop - 5.4) / 0.25) * (1 - smoothstep01((loop - 7) / 0.4));
    head.current.rotation.x = -call * 0.42 + 0.05 * ms * Math.sin(t * 1.2);
    head.current.rotation.y = ms * (0.5 * Math.sin(t * 0.43) * (1 - call));
    jaw.current.rotation.x = 0.1 + call * (0.34 + 0.12 * Math.sin(t * 16));
    all.current.rotation.z = ms * 0.04 * Math.sin(t * 0.9);
  });
  return (
    <group ref={all}>
      <Part geometry={parts.body} />
      <group ref={head} position={[0, 0.4, 0.13]}>
        <Part geometry={parts.head} />
        <group ref={jaw} position={[0, 0.185, 0.12]}><Part geometry={parts.jaw} /></group>
      </group>
    </group>
  );
}

// ── The goat: sure of itself ─────────────────────────────────────────────────────────────────────────────────

function Goat() {
  const parts = useParts(() => {
    const wool = 0xf2e8dc;
    const dark = 0x6b5a66;
    const legs = [[0.08, 0.13], [-0.08, 0.13], [0.08, -0.13], [-0.08, -0.13]].flatMap(([x, z]) => [b([x, 0.1, z], [0.055, 0.2, 0.06], wool), b([x, 0.02, z], [0.06, 0.04, 0.065], dark)]);
    return {
      body: [...legs, b([0, 0.28, 0], [0.25, 0.22, 0.4], wool), b([0, 0.18, 0], [0.22, 0.05, 0.34], 0xdccfc4), b([0, 0.38, -0.21], [0.06, 0.09, 0.05], wool)],
      head: [b([0, 0.05, 0.03], [0.12, 0.2, 0.12], wool), b([0, 0.15, 0.1], [0.14, 0.13, 0.2], wool), b([0, 0.12, 0.2], [0.1, 0.07, 0.04], 0xe0b9ae), b([0, 0.04, 0.17], [0.05, 0.1, 0.04], 0xdccfc4), b([0.05, 0.25, 0.04], [0.035, 0.12, 0.035], dark, 0, -0.35), b([-0.05, 0.25, 0.04], [0.035, 0.12, 0.035], dark, 0, -0.35), b([0.05, 0.31, -0.02], [0.03, 0.08, 0.03], dark, 0, -1), b([-0.05, 0.31, -0.02], [0.03, 0.08, 0.03], dark, 0, -1), b([0.1, 0.17, 0.05], [0.07, 0.03, 0.04], wool), b([-0.1, 0.17, 0.05], [0.07, 0.03, 0.04], wool), b([0.071, 0.17, 0.14], [0.005, 0.02, 0.035], INK), b([-0.071, 0.17, 0.14], [0.005, 0.02, 0.035], INK)],
    };
  });
  const all = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!all.current || !head.current) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    const loop = t % 13;
    const graze = ms * smoothstep01((loop - 2) / 0.8) * (1 - smoothstep01((loop - 7) / 0.8));
    head.current.rotation.x = graze * (1.25 + 0.07 * Math.sin(t * 7));
    head.current.rotation.y = ms * (1 - graze) * 0.5 * Math.sin(t * 0.8);
    // A single, unprompted hop.
    const hop = ms * Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (loop - 10.5) / 0.55))));
    all.current.position.y = hop * 0.3;
    all.current.rotation.x = hop * -0.18;
  });
  return (
    <group ref={all}>
      <Part geometry={parts.body} />
      <group ref={head} position={[0, 0.34, 0.19]}><Part geometry={parts.head} /></group>
    </group>
  );
}

export function Keeper({ who, pos, yaw, range = 0.4 }: { who: KeeperKind; pos: Vec3; yaw: number; range?: number }) {
  return (
    <group position={pos} rotation={[0, yaw, 0]}>
      {who === 'smith' && <Smith />}
      {who === 'player' && <Player />}
      {who === 'cat' && <group scale={1.25}><Cat /></group>}
      {who === 'ducks' && <Ducks range={range} />}
      {who === 'owl' && <Owl />}
      {who === 'pelican' && <group scale={1.15}><Pelican /></group>}
      {who === 'goat' && <group scale={1.15}><Goat /></group>}
    </group>
  );
}
