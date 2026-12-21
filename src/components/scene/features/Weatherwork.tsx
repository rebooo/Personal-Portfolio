import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { chunkElevation, getChunk } from '../../../data/loadChunks';
import { nightFactor } from '../../../state/useWorldStore';
import { daylight } from '../daylight';
import { boxesGeometry, cubeCloudGeometry } from '../mesher';
import { motionScale, sceneTime } from '../motion';
import { SEA_LEVEL } from '../skyLayers';
import type { DecorBox, Vec3 } from '../voxel';

/** Things the wind and the clouds do to the islands: leaning grass, a pennant, the mist where water meets the sea. */

const wind = { uTime: { value: 0 }, uMotion: { value: 1 } };

const floraMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSway;\nuniform float uTime, uMotion;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        // Gusts cross the island from the west as slow, broad waves; blades shiver a little on their own.
        float gust = .5 + .5 * sin(uTime * 1.15 - aSway.y * 1.1);
        float lean = (gust * gust * 1.1 + .16 * sin(uTime * 5.3 + aSway.y * 9.)) * uMotion + .12;
        float up = step(0., normal.y) * .5 + .5;
        transformed.x += lean * aSway.x * up;
        transformed.z += lean * aSway.x * .35 * up;`,
      );
  };
  return m;
})();

export function Flora({ geometry }: { geometry: THREE.BufferGeometry }) {
  useFrame(() => {
    wind.uTime.value = sceneTime.current;
    wind.uMotion.value = motionScale.current;
  });
  return <mesh geometry={geometry} material={floraMaterial} receiveShadow frustumCulled={false} raycast={() => null} />;
}

const pennantMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uMotion;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        float along = floor(transformed.x / .2 + .01);
        transformed.z += uMotion * sin(uTime * 5.2 - along * .85) * .05 * along;
        transformed.y += uMotion * cos(uTime * 3.9 - along * .7) * .018 * along;`,
      );
  };
  return m;
})();

/** The flag on the summit: a swallow-tailed streamer in five stepped folds. */
export function Pennant({ pos }: { pos: Vec3 }) {
  const geometry = useMemo(() => {
    const boxes: DecorBox[] = [];
    for (let i = 0; i < 7; i++) boxes.push({ p: [0.1 + i * 0.2, -0.03 * i, 0], s: [0.199, 0.56 - i * 0.06, 0.05], c: i % 3 === 1 ? 0xffce54 : 0xfa4b3c });
    return boxesGeometry(boxes)!;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh position={pos} geometry={geometry} material={pennantMaterial} castShadow raycast={() => null} />;
}

const mistGeometry = cubeCloudGeometry(26, (n) => [n / 26, (n * 0.618) % 1, (n * 0.7548) % 1, (n * 0.5698) % 1]);

/** Where something falls into the cloud sea: a slow boil of puffs in the colour of the hour. */
export function Mist({ x, z, y, warm = 0, size = 1 }: { x: number; z: number; y: number; warm?: number; size?: number }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: wind.uTime, uWarm: { value: warm }, uSize: { value: size }, uLit: { value: null }, uShade: { value: null } },
        vertexShader: /* glsl */ `
          attribute vec4 aRnd; uniform float uTime, uSize; varying float vLight;
          void main() {
            float age = fract(uTime * (.16 + .08 * aRnd.y) + aRnd.x);
            float a = aRnd.z * 6.283;
            float out1 = (.15 + .95 * aRnd.w) * (.35 + age);
            vec3 p = vec3(cos(a) * out1, (.1 + .75 * aRnd.y) * sin(age * 3.14159) , sin(a) * out1) * uSize;
            float s = (.26 + .3 * aRnd.z) * pow(sin(3.14159 * age), .7) * uSize;
            vLight = .5 + .5 * max(normal.y, 0.) + .15 * normal.x;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position * s + p, 1.);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLit, uShade; uniform float uWarm; varying float vLight;
          void main() {
            vec3 c = mix(uShade, uLit, vLight);
            c = mix(c, vec3(1., .42, .2), uWarm * (.55 - .3 * vLight));
            gl_FragColor = vec4(c, 1.);
            #include <colorspace_fragment>
          }`,
      }),
    [warm, size],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    material.uniforms.uLit.value = daylight.lit;
    material.uniforms.uShade.value = daylight.shade;
  });
  return <mesh position={[x, y, z]} geometry={mistGeometry} material={material} frustumCulled={false} raycast={() => null} />;
}

/** Local height of the cloud sea seen from an island. */
export const seaFrom = (chunkId: string) => {
  const chunk = getChunk(chunkId);
  return SEA_LEVEL - (chunk ? chunkElevation(chunk) : 0);
};

/** The game that is always running: a paddle, a ball that never misses, and a wall that grows back. */
export function ArcadeScreen({ pos }: { pos: Vec3 }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: wind.uTime, uNight: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: /* glsl */ `
          uniform float uTime, uNight; varying vec2 vUv;
          float tri(float x) { return abs(fract(x) * 2. - 1.); }
          void main() {
            vec2 g = floor(vUv * vec2(26., 16.));
            float t = floor(uTime * 14.) / 14.;
            vec3 c = vec3(.07, .11, .17) + .035 * mod(g.y, 2.);
            vec2 ball = floor(vec2(1. + 23. * tri(t * .21), 2. + 8. * tri(t * .37)));
            float pad = floor(clamp(ball.x - 2., 0., 20.));
            float brick = step(11., g.y) * step(g.y, 13.) * step(.5, mod(g.x, 4.));
            float gone = step(.52, fract(sin(floor(g.x / 4.) * 12.9 + g.y * 78.2 + floor(t / 9.) * 3.7) * 43758.5) * mod(t, 9.) / 7.);
            vec3 hue = g.y > 12.5 ? vec3(1., .38, .36) : g.y > 11.5 ? vec3(1., .78, .3) : vec3(.35, .92, .82);
            c = mix(c, hue, brick * (1. - gone));
            if (g.y == 1. && g.x >= pad && g.x < pad + 6.) c = vec3(.98, .95, .84);
            if (g == ball) c = vec3(1., .9, .5);
            gl_FragColor = vec4(c * (1. + .35 * uNight), 1.);
          }`,
      }),
    [],
  );
  useFrame(() => {
    wind.uTime.value = sceneTime.current;
    material.uniforms.uNight.value = nightFactor.current;
  });
  return (
    <mesh position={pos} material={material} raycast={() => null}>
      <planeGeometry args={[0.86, 0.55]} />
    </mesh>
  );
}
