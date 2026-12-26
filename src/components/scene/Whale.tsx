import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { worldBox } from '../../data/loadChunks';
import { nightFactor } from '../../state/useWorldStore';
import { seaGuest } from './CloudSea';
import { daylight } from './daylight';
import { boxesGeometry, cubeCloudGeometry } from './mesher';
import { motionScale, sceneTime, smoothstep01 } from './motion';
import { AIR, airUniforms, horizon } from './Sky';
import { SEA_LEVEL } from './skyLayers';
import type { DecorBox, Vec3 } from './voxel';

/**
 * Something large lives under the clouds. It circles the archipelago, mostly as a travelling swell in the sea, and
 * every so often comes up for a look. Long ago somebody planted a tree on its back and lit a lamp there, and it has
 * been careful with both ever since.
 */

/** Seconds per lap, between breaches, and in the air. */
const LAP = 88;
const EVERY = 29;
const BREACH = 9.5;
const HEIGHT = 7.4;

function breachAge(t: number) {
  return (t + EVERY - 6.5) % EVERY;
}

/** Leave a quiet beat on either side of the whale and its spray. */
export function quietSea(t: number, duration: number) {
  const age = breachAge(t);
  return age > BREACH + 2 && age + duration < EVERY - 2;
}

function whaleBoxes() {
  const boxes: DecorBox[] = [];
  const lit: DecorBox[] = [];
  const box = (p: Vec3, s: Vec3, c: number, rotY = 0, rotX = 0, rotZ = 0) => boxes.push({ p, s, c, rotY, rotX, rotZ });
  const SKIN = [0x6480c8, 0x7391d6, 0x5670b8];
  const BELLY = [0xf2e6da, 0xe3d3cd];
  // Ribs of the body from nose (+z) to tail stock: [half width, top, belly].
  const ribs: [number, number, number][] = [
    [0.62, 0.42, -0.3], [0.92, 0.7, -0.52], [1.12, 0.88, -0.7], [1.22, 1, -0.8], [1.26, 1.06, -0.84], [1.24, 1.06, -0.84], [1.18, 1, -0.78],
    [1.06, 0.92, -0.66], [0.9, 0.8, -0.5], [0.72, 0.66, -0.34], [0.54, 0.52, -0.2], [0.38, 0.4, -0.08], [0.26, 0.3, 0.02],
  ];
  const STEP = 0.54;
  ribs.forEach(([w, top, low], n) => {
    const z = 3 - n * STEP;
    const mid = low + (top - low) * 0.42;
    box([0, (top + mid) / 2, z], [w * 2, top - mid, STEP], SKIN[n % 3 === 1 ? 1 : 0]);
    box([0, top + 0.06, z], [w * 1.25, 0.14, STEP], SKIN[2]);
    // Pleated throat, plain belly further back.
    if (n < 7) for (let k = -2; k <= 2; k++) box([(k * w * 2) / 5, (low + mid) / 2, z], [(w * 2) / 5 - 0.05, mid - low, STEP], BELLY[(k + 2) % 2]);
    else box([0, (low + mid) / 2, z], [w * 1.8, mid - low, STEP], BELLY[0]);
  });
  // Mouth line, eyes, barnacles.
  for (const s of [-1, 1]) {
    box([s * 1.02, -0.06, 2.1], [0.1, 0.07, 1.6], 0x44598f, s * -0.22);
    box([s * 1.225, 0.12, 1.3], [0.06, 0.2, 0.2], 0x1b2140);
    box([s * 1.25, 0.17, 1.35], [0.04, 0.07, 0.07], 0xffffff);
    box([s * 1.62, -0.42, 0.85], [1.15, 0.16, 0.62], SKIN[0], s * 0.5, 0, s * -0.34);
    box([s * 2.12, -0.62, 0.48], [0.55, 0.13, 0.42], SKIN[1], s * 0.7, 0, s * -0.34);
    box([s * 0.62, 0.3, -4.35], [1.15, 0.14, 0.62], SKIN[0], s * 0.5);
    box([s * 1.12, 0.32, -4.72], [0.55, 0.12, 0.42], SKIN[1], s * 0.75);
    for (let k = 0; k < 4; k++) box([s * (0.5 + (k % 2) * 0.24), 0.52 + (k % 3) * 0.17, 2.9 - k * 0.27], [0.13, 0.1, 0.13], 0xd9cfe2);
  }
  // The garden: turf, a wind-bent cherry, a stone lamp and a two-step path up to it.
  box([0, 1.18, 0.1], [1.35, 0.16, 1.5], 0x6fae55);
  box([0.1, 1.25, -0.5], [1, 0.1, 0.7], 0x86c25c);
  box([-0.28, 1.62, 0], [0.16, 0.8, 0.16], 0x7a4450, 0, 0, 0.14);
  box([-0.4, 2.1, 0], [1.05, 0.42, 0.95], 0xff9fb8);
  box([-0.55, 2.42, 0.05], [0.72, 0.34, 0.66], 0xffc3cf);
  box([-0.02, 2.02, 0.34], [0.5, 0.3, 0.44], 0xf07f9f);
  box([0.42, 1.36, 0.42], [0.3, 0.12, 0.3], 0xa7a3b8);
  box([0.42, 1.52, 0.42], [0.12, 0.24, 0.12], 0x918da6);
  box([0.42, 1.86, 0.42], [0.36, 0.08, 0.36], 0x918da6);
  box([0.42, 1.94, 0.42], [0.18, 0.08, 0.18], 0xa7a3b8);
  lit.push({ p: [0.42, 1.73, 0.42], s: [0.2, 0.2, 0.2], c: 0xffd27a });
  return { body: boxesGeometry(boxes)!, lamp: boxesGeometry(lit)! };
}

const bend = { uBeat: { value: 0 }, uFlex: { value: 1 } };
/** How deep in the far mist it is swimming: 0 clear, 1 gone. One value for the whole animal, so it fades as a body. */
const veil = { uVeil: { value: 0 }, uScreen: { value: 1 }, ...airUniforms };
const VEIL = /* glsl */ `
${AIR}
uniform float uVeil, uScreen;
// It thins out brush-stroke by brush-stroke, so whatever is behind it (the sun, even) shows through.
vec3 veiled(vec3 c) {
  vec2 px = brush(gl_FragCoord.xy / uScreen / vec2(aspect, 1.));
  if (hash(px + 7.) < uVeil) discard;
  return mix(c, air(px), uVeil * .6);
}`;

/** The spine flexes: a slow beat that grows towards the flukes, and fins that row with it. */
function swimming<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bend, veil);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${VEIL}`)
      .replace('#include <opaque_fragment>', `outgoingLight = veiled(outgoingLight);
#include <opaque_fragment>`);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBeat, uFlex;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        float back = max(0., .6 - transformed.z) / 5.;
        transformed.y += uFlex * sin(uBeat - transformed.z * .5) * back * back * 1.5;
        float fin = max(0., abs(transformed.x) - 1.28);
        transformed.y += uFlex * sin(uBeat + .8) * fin * .7;`,
      );
  };
  return m;
}

const SPRAY = 44;
const _at = new THREE.Vector3();

export function Whale() {
  const root = useRef<THREE.Group>(null);
  const spray = useRef<THREE.Mesh>(null);
  const { body, lamp } = useMemo(whaleBoxes, []);
  const skin = useMemo(() => swimming(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 })), []);
  const glass = useMemo(() => swimming(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })), []);
  const drops = useMemo(() => cubeCloudGeometry(SPRAY, (n) => [n / SPRAY, (n * 0.618) % 1, (n * 0.7548) % 1, (n * 0.5698) % 1]), []);
  const sprayMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { ...veil, uAge: { value: 9 }, uLit: { value: null }, uShade: { value: null } },
        vertexShader: /* glsl */ `
          attribute vec4 aRnd; uniform float uAge; varying float vLight;
          void main() {
            float t = uAge * (.8 + .4 * aRnd.w);
            float a = aRnd.x * 6.283 + aRnd.y;
            vec3 p = vec3(cos(a), 0., sin(a)) * (1. + (1.2 + 2.4 * aRnd.y) * t);
            p.y = (2.6 + 3.4 * aRnd.z) * t - 3.1 * t * t;
            float s = (.3 + .5 * aRnd.w) * smoothstep(0., .15, uAge) * (1. - smoothstep(1.2, 2.3, uAge));
            vLight = .45 + .55 * max(normal.y, 0.) + .2 * max(normal.x, 0.);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position * s + p, 1.);
          }`,
        fragmentShader: /* glsl */ `
          ${VEIL}
          uniform vec3 uLit, uShade; varying float vLight;
          void main() {
            gl_FragColor = vec4(veiled(mix(uShade, uLit, vLight)), 1.);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  useEffect(
    () => () => {
      for (const d of [body, lamp, drops, skin, glass, sprayMat]) d.dispose();
      seaGuest.w = 0;
    },
    [body, lamp, drops, skin, glass, sprayMat],
  );

  const orbit = useMemo(() => ({ rx: worldBox.width / 2 + 6.2, rz: worldBox.depth / 2 + 6.6 }), []);
  const last = useRef({ under: true, splashAt: -99 });

  useFrame(({ camera, gl }) => {
    const g = root.current;
    const sp = spray.current;
    if (!g || !sp) return;
    const ms = motionScale.current;
    const t = sceneTime.current;
    // Under reduced motion it rests at the surface, off to the right, lamp lit.
    const still = ms === 0;
    const a = still ? -0.5 : -1.02 + (t * Math.PI * 2) / LAP;
    const x = worldBox.cx + Math.cos(a) * orbit.rx;
    const z = worldBox.cz + Math.sin(a) * orbit.rz;
    const vx = -Math.sin(a) * orbit.rx;
    const vz = Math.cos(a) * orbit.rz;

    // First appearance a few seconds after arrival, then every half minute or so.
    const into = breachAge(t) / BREACH;
    const rise = into < 1 ? Math.sin(Math.PI * into) : 0;
    const depth = -2.9 + rise * HEIGHT;
    g.position.set(x, SEA_LEVEL + (still ? 0.5 : depth), z);
    const pitch = into < 1 && !still ? Math.cos(Math.PI * into) * 0.78 : 0;
    g.rotation.set(-pitch, Math.atan2(vx, vz), into < 1 ? 0.16 * Math.sin(Math.PI * 2 * into) : 0.04 * Math.sin(t * 0.7), 'YXZ');
    bend.uBeat.value = t * 1.9;
    bend.uFlex.value = still ? 0 : 1;
    glass.color.setScalar(0.9 + 0.55 * nightFactor.current);

    _at.set(x, SEA_LEVEL, z).project(camera);
    const up = _at.y * 0.5 + 0.5;
    veil.uVeil.value = smoothstep01((up - horizon.value + 0.17) / 0.17);
    veil.uScreen.value = gl.domElement.height;
    sprayMat.uniforms.uVeil.value = veil.uVeil.value;
    sprayMat.uniforms.uScreen.value = veil.uScreen.value;
    g.visible = veil.uVeil.value < 0.995;

    // The sea lifts over its back while it cruises, and closes again behind it.
    seaGuest.set(x, z, 3.2, still ? 0 : 1.7 * (1 - smoothstep01(rise * 3)));

    const under = depth < -0.35;
    if (under !== last.current.under && !still) {
      last.current = { under, splashAt: t };
      sp.position.set(x, SEA_LEVEL + 0.2, z);
    }
    const age = t - last.current.splashAt;
    sp.visible = age < 2.4 && g.visible;
    sprayMat.uniforms.uAge.value = age;
    sprayMat.uniforms.uLit.value = daylight.lit;
    sprayMat.uniforms.uShade.value = daylight.shade;
  });

  return (
    <>
      <group ref={root}>
        <mesh geometry={body} material={skin} castShadow receiveShadow frustumCulled={false} raycast={() => null} />
        <mesh geometry={lamp} material={glass} frustumCulled={false} raycast={() => null} />
      </group>
      <mesh ref={spray} geometry={drops} material={sprayMat} frustumCulled={false} raycast={() => null} />
    </>
  );
}
