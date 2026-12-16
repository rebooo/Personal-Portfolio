import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { cubeCloudGeometry } from '../mesher';
import { sceneTime } from '../motion';
import type { Vec3 } from '../voxel';

// Adjacent strands share a lip. Each has a solid end and sheds a tiny cooling drop.
const lengths = [3.75, 4.85, 5.9, 5.35, 4.25];

export function LavaFall({ pos, yaw }: { pos: Vec3; yaw: number }) {
  const shader = useRef<THREE.ShaderMaterial>(null);
  const geo = useMemo(() => cubeCloudGeometry(lengths.length * 2, (i) => {
    const lane = i % lengths.length;
    return [lane - 2, lengths[lane], i < lengths.length ? 0 : 1, (lane * .39) % 1];
  }), []);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(() => {
    if (!shader.current) return;
    shader.current.uniforms.time.value = sceneTime.current;
    shader.current.uniforms.night.value = nightFactor.current;
  });
  return <mesh position={pos} rotation={[0, yaw, 0]} geometry={geo} frustumCulled={false} raycast={() => null}>
    <shaderMaterial ref={shader} uniforms={{ time: { value: 0 }, night: { value: 0 } }}
      vertexShader={`
        uniform float time;
        attribute vec4 aRnd;
        varying float lane, depth, shade, drop;
        void main() {
          lane = aRnd.x;
          float seed = aRnd.w;
          float end = aRnd.y + .12 * sin(time * 2.2 + seed * 6.28);
          vec3 p = position * vec3(.098, end, .3 - .035 * abs(lane));
          p.y -= end * .5 + .006;
          drop = aRnd.z;
          if (drop > .5) {
            float age = fract(time * (.61 + seed * .18) + seed);
            p = position * vec3(.075, .13, .075) * (1. - age * age);
            p.y -= end + age * (.8 + 1.7 * age);
          }
          p.x += lane * .098;
          depth = -p.y;
          shade = 1. - .19 * abs(normal.x) - .12 * max(-normal.y, 0.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        }`}
      fragmentShader={`
        uniform float time, night;
        varying float lane, depth, shade, drop;
        void main() {
          float row = floor(depth * 8.) * .125;
          float flow = row - time * (1.05 - .09 * abs(lane));
          float seam = sin(flow * 4.1 + lane * 1.4) + .45 * sin(flow * 8. + lane);
          float heat = .68 - .17 * abs(lane) + .28 * seam;
          vec3 magma = mix(vec3(.88,.19,.055), vec3(1.,.51,.09), smoothstep(.0,.55,heat));
          magma = mix(magma, vec3(1.,.86,.33), smoothstep(.52,1.,heat));
          gl_FragColor = vec4(magma * shade * (1. + night * .09 + drop * .1), 1.);
        }`} />
  </mesh>;
}
