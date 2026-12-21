import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { chunkOrigin, chunks } from '../../data/loadChunks';
import { TOTAL_BOOS, nightFactor, useWorldStore } from '../../state/useWorldStore';
import { chunkLayout, sceneExtents } from './layout';
import { cubeCloudGeometry } from './mesher';
import { motionScale, sceneDt, sceneTime } from './motion';
import { SEA_LEVEL } from './skyLayers';
import { mulberry32 } from './voxel';

const PETALS = 84;

/** Cherry blossom carried off the Library's trees, over the bridges and down into the clouds. */
export function Petals() {
  const from = useMemo(() => {
    const c = chunks.find((q) => q.biome === 'library');
    if (!c) return null;
    const l = chunkLayout(c);
    return new THREE.Vector3(l.cx, l.topY - 0.6, l.cz);
  }, []);
  const geometry = useMemo(() => {
    const rng = mulberry32(31);
    return cubeCloudGeometry(PETALS, () => [rng(), rng(), rng(), rng()]);
  }, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uMotion: { value: 1 } },
        vertexShader: /* glsl */ `
          attribute vec4 aRnd; uniform float uTime, uMotion; varying float vA, vTint;
          void main() {
            float life = 13. + 9. * aRnd.y;
            float age = fract(uTime / life + aRnd.x);
            float s = age * life;
            vec3 p = vec3((aRnd.z - .5) * 5., (aRnd.w - .5) * 1.4, (aRnd.y - .5) * 5.);
            // The wind takes them east, dropping them in long, looping steps.
            p.x += s * (.62 + .3 * aRnd.w) + .5 * sin(s * .9 + aRnd.x * 20.);
            p.z += s * (-.16 + .3 * aRnd.z) + .5 * cos(s * .7 + aRnd.w * 20.);
            p.y += -s * (.16 + .16 * aRnd.z) + .32 * sin(s * 1.5 + aRnd.y * 20.);
            float a = s * 2.4 + aRnd.x * 6.28, b = s * 1.7 + aRnd.z * 6.28;
            vec3 q = position * vec3(.095, .02, .075);
            q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz;
            q.xz = mat2(cos(b), sin(b), -sin(b), cos(b)) * q.xz;
            vA = smoothstep(0., .06, age) * (1. - smoothstep(.86, 1., age)) * uMotion;
            vTint = aRnd.w;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(q * vA + p, 1.);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uNight; varying float vA, vTint;
          void main() { gl_FragColor = vec4(mix(vec3(1., .62, .72), vec3(1., .86, .86), vTint) * mix(1., .62, uNight), vA); }`,
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(() => {
    material.uniforms.uTime.value = sceneTime.current;
    material.uniforms.uNight.value = nightFactor.current;
    material.uniforms.uMotion.value = motionScale.current;
  });
  if (!from) return null;
  return <mesh position={from} geometry={geometry} material={material} frustumCulled={false} raycast={() => null} />;
}

const PER_ISLAND = 13;

/**
 * The thank-you. Once every Boo has been found, each island lets go of its paper lanterns, and after that they rise
 * again on every night you visit.
 */
export function SkyLanterns() {
  const all = useWorldStore((s) => s.found.length >= TOTAL_BOOS && TOTAL_BOOS > 0);
  const geometry = useMemo(() => {
    const rng = mulberry32(808);
    const g = cubeCloudGeometry(chunks.length * PER_ISLAND, () => [rng(), rng(), rng(), rng()]);
    const home = new Float32Array(chunks.length * PER_ISLAND * 24 * 3);
    chunks.forEach((c, n) => {
      const [x, , z] = chunkOrigin(c);
      const l = chunkLayout(c);
      for (let q = 0; q < PER_ISLAND; q++) {
        const hx = x + (rng() - 0.5) * 5;
        const hz = z + (rng() - 0.5) * 5;
        for (let v = 0; v < 24; v++) home.set([hx, l.elevation + 2, hz], ((n * PER_ISLAND + q) * 24 + v) * 3);
      }
    });
    g.setAttribute('aHome', new THREE.BufferAttribute(home, 3));
    return g;
  }, []);
  const rise = sceneExtents().top - SEA_LEVEL + 12;
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uShow: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute vec4 aRnd; attribute vec3 aHome; uniform float uTime, uShow; varying float vGlow, vTint;
          void main() {
            float age = fract(uTime / (34. + 14. * aRnd.y) + aRnd.x);
            vec3 p = aHome;
            p.y += age * ${rise.toFixed(1)};
            p.x += age * 5. + .5 * sin(uTime * .35 + aRnd.z * 20.);
            p.z += -age * 2. + .5 * cos(uTime * .29 + aRnd.w * 20.);
            float s = smoothstep(0., .04, age) * (1. - smoothstep(.8, 1., age)) * smoothstep(aRnd.w * .6, aRnd.w * .6 + .4, uShow);
            vec3 q = position * vec3(.3, .4, .3);
            q.xz *= 1. + .28 * position.y;   // wider at the top, like paper over a hoop
            vGlow = .5 - position.y;
            vTint = aRnd.z;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(q * s + p, 1.);
          }`,
        fragmentShader: /* glsl */ `
          varying float vGlow, vTint;
          void main() {
            vec3 paper = mix(vec3(.96, .42, .22), vec3(1., .62, .3), vTint);
            gl_FragColor = vec4(mix(paper, vec3(1., .93, .62), vGlow * vGlow), 1.);
          }`,
      }),
    [rise],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const goal = all && nightFactor.current > 0.55 ? 1 : 0;
    const u = material.uniforms;
    u.uShow.value = THREE.MathUtils.damp(u.uShow.value, goal, 0.7, sceneDt.current);
    u.uTime.value = sceneTime.current;
    if (mesh.current) mesh.current.visible = u.uShow.value > 0.01;
  });
  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} raycast={() => null} />;
}
