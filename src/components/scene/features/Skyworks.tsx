import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { boxesGeometry, cubeCloudGeometry } from '../mesher';
import { sceneTime } from '../motion';
import type { DecorBox, Vec3 } from '../voxel';
import { Mist } from './Weatherwork';

function sails() {
  const boxes: DecorBox[] = [
    { p: [0, 0, 0.1], s: [0.35, 0.35, 0.3], c: 0x773e2e },
    { p: [0, 0, 0.28], s: [0.21, 0.21, 0.12], c: 0xffb037 },
  ];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const part = (x: number, y: number, z: number, s: Vec3, c: number) => {
      boxes.push({ p: [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z], s, c, rotZ: a });
    };
    part(0, 0.84, 0.04, [0.085, 1.48, 0.1], 0x74382c);
    part(0.18, 1.02, 0, [0.31, 1.02, 0.06], 0xfff4ce);
    part(0.18, 1.38, 0, [0.32, 0.15, 0.08], 0xeb4832);
    for (const y of [0.58, 0.94, 1.52]) part(0.17, y, 0.045, [0.37, 0.037, 0.055], 0xbf7744);
  }
  return boxesGeometry(boxes)!;
}

export function Mill({ pos }: { pos: Vec3 }) {
  const mesh = useRef<THREE.Mesh>(null);
  const geo = useMemo(sails, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(() => {
    const t = sceneTime.current;
    if (mesh.current) mesh.current.rotation.z = 0.68 - 0.35 * t + 0.13 * Math.sin(t * 0.94);
  });
  return <mesh position={pos} geometry={geo} ref={mesh} castShadow receiveShadow raycast={() => null}>
    <meshLambertMaterial vertexColors />
  </mesh>;
}

// Fill the spring's cross-section so the silhouette and currents also break up in profile.
function spillwayGeometry() {
  const lengths = [2.45, 3.85, 4.2, 5.6, 5.2, 4.75, 3.6, 2.95];
  const layers = [0.82, 0.18, 0, 0.54];
  const count = lengths.length * layers.length;
  // One drop per three strands, all in the same draw as the water.
  const geo = cubeCloudGeometry(count + Math.ceil(count / 3), (i) => {
    const index = i < count ? i : (i - count) * 3;
    const x = index % lengths.length;
    const z = Math.floor(index / lengths.length);
    const seed = (x * .618 + z * .373) % 1;
    const length = lengths[x] - layers[z] + .38 * (seed - .5);
    return [x - 3.5, z - 1.5, length, i < count ? seed : seed + 1];
  });
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -4, 0), 4.1);
  return geo;
}

/** `fall` = drop from the lip to the cloud sea; every strand lands. */
export function Spillway({ pos, fall }: { pos: Vec3; fall: number }) {
  const shader = useRef<THREE.ShaderMaterial>(null);
  const geo = useMemo(spillwayGeometry, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(() => {
    if (!shader.current) return;
    shader.current.uniforms.time.value = sceneTime.current;
    shader.current.uniforms.night.value = nightFactor.current;
  });
  const uniforms = useMemo(() => ({ time: { value: 0 }, night: { value: 0 }, fall: { value: fall } }), [fall]);
  return <><Mist x={pos[0]} y={pos[1] - fall + 0.35} z={pos[2]} size={1.25} />
  <mesh position={pos} geometry={geo} frustumCulled={false} raycast={() => null}>
    <shaderMaterial ref={shader} uniforms={uniforms}
      vertexShader={`
        uniform float time, fall;
        attribute vec4 aRnd;
        varying float depth, seed, shade, drop;
        void main() {
          seed = fract(aRnd.w);
          drop = step(1., aRnd.w);
          float lengthY = fall + .45 - (5.8 - aRnd.z) * .12 + .11 * sin(time * 3.2 + seed * 6.28);
          vec3 p = position * vec3(.105, lengthY, .1);
          p.y -= lengthY * .5;
          if (drop > .5) {
            // Reuse the drops for short outward splash arcs at the mist line.
            float age = fract(time * (1.3 + .5 * seed) + seed);
            float arc = 4. * age * (1. - age);
            p = position * vec3(.085, .13, .085) * arc;
            p.xz += normalize(aRnd.xy) * age * (.45 + .4 * seed);
            p.y += .65 - fall + arc * (.65 + .6 * seed);
          }
          p.xz += aRnd.xy * vec2(.105, .1);
          depth = -p.y;
          shade = .94 + .06 * normal.z - .08 * abs(normal.x) + .04 * aRnd.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        }`}
      fragmentShader={`
        uniform float time, night;
        varying float depth, seed, shade, drop;
        void main() {
          // Compress the travel coordinate with depth so the current accelerates.
          float travel = depth / (1. + .035 * depth);
          float flow = travel - time * (3.55 + .65 * seed);
          float ripple = sin(flow * 4.2 + seed * 6.28);
          float streak = abs(fract(flow * .49 + seed * 2.7) - .5);
          float foam = 1. - smoothstep(.018, .085 + .045 * seed, streak);
          float lip = 1. - smoothstep(.06, .24, depth - .06 * ripple);
          vec3 water = mix(vec3(.09,.65,.81), vec3(.36,.9,1.), .8 * seed + .1 + .22 * ripple) * shade;
          water = mix(water, vec3(.83,1.,1.), max(drop, max(lip, foam)));
          gl_FragColor = vec4(water * mix(vec3(1.),vec3(.44,.76,.95),night),1.);
        }`} />
  </mesh></>;
}
