import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { boxesGeometry } from '../mesher';
import { sceneTime } from '../motion';
import type { DecorBox, Vec3 } from '../voxel';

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
    <meshStandardMaterial vertexColors roughness={1} />
  </mesh>;
}

// Stepped ribbons of water break into drops below the island. A single draw, no transparent sorting.
export function Spillway({ pos }: { pos: Vec3 }) {
  const shader = useRef<THREE.ShaderMaterial>(null);
  useFrame(() => {
    if (!shader.current) return;
    shader.current.uniforms.time.value = sceneTime.current;
    shader.current.uniforms.night.value = nightFactor.current;
  });
  return <mesh position={[pos[0], pos[1] - 4, pos[2]]} raycast={() => null}>
    <boxGeometry args={[0.84, 8, 0.4]} />
    <shaderMaterial ref={shader} uniforms={{ time: { value: 0 }, night: { value: 0 } }}
      vertexShader="varying vec3 p; void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}"
      fragmentShader={`
        uniform float time, night;
        varying vec3 p;
        void main() {
          float d = 4. - p.y;
          float lane = floor((p.x + .42)*10.);
          float seed = fract(sin(lane*9.41)*534.2);
          float edge = abs(lane-3.5);
          float flow = d - time * (2.45 + seed*.8);
          float line = fract(flow*.53 + seed + lane * .47);
          float end = 4.6 - edge*.72 + seed*1.5;
          if(d > end && (line > .12 || d > end+2.)) discard;
          vec3 water = mix(vec3(.09,.65,.81),vec3(.36,.90,1.),seed);
          if(line < .075 || d < seed*.3 || d > end || abs(p.z)<.19) water = vec3(.83,1.,1.);
          gl_FragColor = vec4(water * mix(vec3(1.),vec3(.44,.76,.95),night),1.);
        }`} />
  </mesh>;
}
