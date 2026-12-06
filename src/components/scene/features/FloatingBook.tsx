import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { nightFactor } from '../../../state/useWorldStore';
import { motionScale, sceneTime } from '../motion';
import type { Vec3 } from '../voxel';

const BOB_AMP = 0.06;
const BOB_PERIOD = 3; // s
const SPIN = 0.35; // rad/s
const SPARKLES = 3;

const SPARK_VERT = /* glsl */ `
attribute vec4 aRnd;
uniform float uTime;
uniform float uZoom;
uniform float uDpr;
uniform float uMotion;
uniform float uNight;
varying float vAlpha;
void main() {
  float ang = aRnd.x * 6.2831;
  vec3 rest = vec3(cos(ang) * 0.26, 0.18 + aRnd.w * 0.3, sin(ang) * 0.2);
  float t = uTime * (0.4 + aRnd.y * 0.4) + ang;
  vec3 moving = vec3(cos(t * 1.3) * 0.28 * (0.6 + aRnd.z), 0.12 + 0.4 * fract(uTime * 0.12 * (0.6 + aRnd.y) + aRnd.w), sin(t * 1.3) * 0.22 * (0.6 + aRnd.z));
  vec3 p = mix(rest, moving, uMotion);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  float tw = 0.55 + 0.45 * sin(uTime * (1.6 + aRnd.y * 1.5) + ang * 3.0);
  vAlpha = mix(0.55, 0.95, uNight) * mix(0.8, tw, uMotion);
  gl_PointSize = max(1.5, 0.05 * uZoom * uDpr);
}
`;
const SPARK_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  gl_FragColor = vec4(1.0, 0.93, 0.62, vAlpha * a * a);
}
`;

function buildPages() {
  const make = (x: number, rz: number) => {
    const g = new THREE.BoxGeometry(0.17, 0.014, 0.24);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.035, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz)), new THREE.Vector3(1, 1, 1)));
    return g;
  };
  const a = make(-0.092, -0.17);
  const b = make(0.092, 0.17);
  const merged = mergeGeometries([a, b], false);
  a.dispose();
  b.dispose();
  return merged;
}

/**
 * An open book hovering above a lectern: leather cover + two page slabs (unlit, cream, with a faint glow that grows at
 * night) and a few sparkle motes. Bobs ±0.06 over ~3 s and turns slowly; rests still when motion is reduced.
 */
export function FloatingBook({ pos }: { pos: Vec3 }) {
  const group = useRef<THREE.Group>(null);
  const pageMat = useRef<THREE.MeshBasicMaterial>(null);
  const pages = useMemo(buildPages, []);
  const sparkGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKLES * 3), 3));
    const rnd = new Float32Array(SPARKLES * 4);
    for (let i = 0; i < SPARKLES; i++) {
      rnd[i * 4] = i / SPARKLES + 0.1;
      rnd[i * 4 + 1] = ((i * 0.618) % 1) * 0.9 + 0.1;
      rnd[i * 4 + 2] = ((i * 0.754) % 1);
      rnd[i * 4 + 3] = ((i * 0.569 + 0.2) % 1);
    }
    g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
    return g;
  }, []);
  const sparkMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SPARK_VERT,
        fragmentShader: SPARK_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uTime: { value: 0 }, uZoom: { value: 80 }, uDpr: { value: 1 }, uMotion: { value: 1 }, uNight: { value: 0 } },
      }),
    [],
  );
  useEffect(
    () => () => {
      pages.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
    },
    [pages, sparkGeo, sparkMat],
  );

  useFrame((state) => {
    const t = sceneTime.current;
    const ms = motionScale.current;
    const n = nightFactor.current;
    const g = group.current;
    if (g) {
      g.position.y = BOB_AMP * ms * Math.sin(t * ((Math.PI * 2) / BOB_PERIOD));
      g.rotation.y = t * SPIN;
    }
    pageMat.current?.color.setScalar(0.88 + 0.55 * n);
    const u = sparkMat.uniforms;
    u.uTime.value = t;
    u.uMotion.value = ms;
    u.uNight.value = n;
    u.uZoom.value = (state.camera as THREE.OrthographicCamera).zoom;
    u.uDpr.value = state.gl.getPixelRatio();
  });

  return (
    <group position={pos}>
      <group ref={group}>
        <mesh castShadow raycast={() => null}>
          <boxGeometry args={[0.4, 0.03, 0.28]} />
          <meshStandardMaterial color="#7a2f2f" roughness={0.8} flatShading />
        </mesh>
        <mesh geometry={pages} frustumCulled={false} raycast={() => null}>
          <meshBasicMaterial ref={pageMat} color="#f4ead2" toneMapped={false} />
        </mesh>
        <points geometry={sparkGeo} material={sparkMat} frustumCulled={false} raycast={() => null} />
      </group>
    </group>
  );
}
