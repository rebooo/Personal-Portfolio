import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { linearRGB } from '../mesher';
import { motionScale, sceneTime } from '../motion';
import { hashString, mulberry32, type Vec3 } from '../voxel';

const BUTTERFLIES = 4;
const FIREFLIES = 8;
const WING_COLORS = [0xffb347, 0xf7e86a, 0xffffff, 0xe46fd0, 0x6fb7ff];

const BUTTERFLY_VERT = /* glsl */ `
attribute vec3 aHome;
attribute vec4 aRnd; // x: phase, y: speed, z: unused, w: size
attribute vec3 color;
uniform float uTime;
uniform float uMotion;
uniform float uNight;
varying vec3 vCol;
varying float vAlpha;

void main() {
  float ph = aRnd.x * 6.2831;
  float t = uTime * (0.35 + 0.25 * aRnd.y);
  // Slow, erratic lissajous wander 0.2–1.2 above the flowers.
  vec3 w = vec3(
    0.8 * sin(t * 1.1 + ph) + 0.25 * sin(t * 2.3 + ph * 2.0),
    0.7 + 0.4 * sin(t * 0.9 + ph * 1.7) + 0.1 * sin(t * 3.1 + ph),
    0.8 * cos(t * 0.8 + ph * 1.3) + 0.2 * cos(t * 1.9 + ph));
  vec3 vel = vec3(
    0.88 * cos(t * 1.1 + ph) + 0.575 * cos(t * 2.3 + ph * 2.0),
    0.0,
    -0.64 * sin(t * 0.8 + ph * 1.3) - 0.38 * sin(t * 1.9 + ph));
  float yaw = atan(vel.x, vel.z);
  vec3 f = vec3(sin(yaw), 0.0, cos(yaw));
  vec3 r = vec3(cos(yaw), 0.0, -sin(yaw));
  float flap = sin(uTime * (34.0 + aRnd.y * 10.0) + ph * 3.0);
  // Wings beat between ~10° and ~55° above level; at rest (reduced motion) they sit half open on the flowers.
  float phi = mix(0.45, 0.17 + 0.8 * (0.5 + 0.5 * flap), uMotion);
  vec3 local = r * (position.x * cos(phi)) + vec3(0.0, 1.0, 0.0) * (abs(position.x) * sin(phi)) + f * position.z;
  float size = 0.8 + 0.5 * aRnd.w;
  vec3 p = aHome + mix(vec3(0.0, 0.16, 0.0), w, uMotion) + local * size;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vCol = color;
  vAlpha = 1.0 - uNight;
  if (vAlpha < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const BUTTERFLY_FRAG = /* glsl */ `
varying vec3 vCol;
varying float vAlpha;
void main() { gl_FragColor = vec4(vCol, vAlpha); }
`;

const FIREFLY_VERT = /* glsl */ `
attribute vec4 aRnd; // x: phase, y: speed, z: blink phase, w: size
uniform float uTime;
uniform float uMotion;
uniform float uNight;
uniform float uZoom;
uniform float uDpr;
varying float vAlpha;
void main() {
  float ph = aRnd.x * 6.2831;
  float t = uTime * (0.25 + 0.3 * aRnd.y);
  vec3 w = vec3(0.35 * sin(t * 1.3 + ph), 0.14 * sin(t * 0.9 + ph * 2.0), 0.35 * cos(t * 1.1 + ph * 1.4));
  vec3 p = position + w * uMotion;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  // Slow blink; steady (but visible) when motion is off.
  float blink = smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(uTime * (0.5 + 0.4 * aRnd.y) + aRnd.z * 30.0));
  vAlpha = uNight * mix(0.6, 0.25 + 0.75 * blink, uMotion);
  gl_PointSize = max(2.0, 0.085 * (0.7 + 0.6 * aRnd.w) * uZoom * uDpr);
}
`;
const FIREFLY_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  gl_FragColor = vec4(0.78, 1.0, 0.32, vAlpha * a * a);
}
`;

function buildButterflies(homes: Vec3[], seed: string): THREE.BufferGeometry | null {
  if (homes.length === 0) return null;
  const rng = mulberry32(hashString(seed) ^ 0xb077e2f1);
  const pos: number[] = [];
  const home: number[] = [];
  const rnd: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let n = 0; n < BUTTERFLIES; n++) {
    const h = homes[n % homes.length];
    const [r, g, b] = linearRGB(WING_COLORS[Math.floor(rng() * WING_COLORS.length)]);
    const phase = rng();
    const speed = rng();
    const size = rng();
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      // Wing hinged at the body (x = 0), spanning to ±0.1, slightly swept back.
      pos.push(0, 0, -0.035, side * 0.1, 0, -0.045, side * 0.1, 0, 0.04, 0, 0, 0.055);
      for (let v = 0; v < 4; v++) {
        home.push(h[0], h[1], h[2]);
        rnd.push(phase, speed, 0, size);
        col.push(r, g, b);
      }
      if (side > 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aHome', new THREE.BufferAttribute(new Float32Array(home), 3));
  g.setAttribute('aRnd', new THREE.BufferAttribute(new Float32Array(rnd), 4));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  return g;
}

function buildFireflies(spots: Vec3[], seed: string): THREE.BufferGeometry | null {
  if (spots.length === 0) return null;
  const rng = mulberry32(hashString(seed) ^ 0x1f3a9d77);
  const pos = new Float32Array(FIREFLIES * 3);
  const rnd = new Float32Array(FIREFLIES * 4);
  for (let n = 0; n < FIREFLIES; n++) {
    const s = spots[n % spots.length];
    pos[n * 3] = s[0] + (rng() - 0.5) * 0.7;
    pos[n * 3 + 1] = s[1] + 0.12 + rng() * 0.45; // just above the crowns
    pos[n * 3 + 2] = s[2] + (rng() - 0.5) * 0.7;
    rnd[n * 4] = rng();
    rnd[n * 4 + 1] = rng();
    rnd[n * 4 + 2] = rng();
    rnd[n * 4 + 3] = rng();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  return g;
}

/**
 * Close-up ambience of a forest-like chunk (a `critters` feature): by day a few butterflies flap over the flower
 * patches, at night fireflies blink just above the treetops; they crossfade with the night factor. Two GPU-animated
 * meshes; reduced motion parks the butterflies on the flowers and keeps the fireflies steady.
 */
export function Critters({ butterflies, fireflies, seed }: { butterflies: Vec3[]; fireflies: Vec3[]; seed: string }) {
  const bGeo = useMemo(() => buildButterflies(butterflies, seed), [butterflies, seed]);
  const fGeo = useMemo(() => buildFireflies(fireflies, seed), [fireflies, seed]);
  const bMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BUTTERFLY_VERT,
        fragmentShader: BUTTERFLY_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uNight: { value: 0 } },
      }),
    [],
  );
  const fMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FIREFLY_VERT,
        fragmentShader: FIREFLY_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uNight: { value: 0 }, uZoom: { value: 80 }, uDpr: { value: 1 } },
      }),
    [],
  );
  useEffect(
    () => () => {
      bGeo?.dispose();
      fGeo?.dispose();
      bMat.dispose();
      fMat.dispose();
    },
    [bGeo, fGeo, bMat, fMat],
  );

  useFrame((state) => {
    const t = sceneTime.current;
    const ms = motionScale.current;
    const n = nightFactor.current;
    for (const u of [bMat.uniforms, fMat.uniforms]) {
      u.uTime.value = t;
      u.uMotion.value = ms;
      u.uNight.value = n;
    }
    fMat.uniforms.uZoom.value = (state.camera as THREE.OrthographicCamera).zoom;
    fMat.uniforms.uDpr.value = state.gl.getPixelRatio();
  });

  return (
    <>
      {bGeo && <mesh geometry={bGeo} material={bMat} frustumCulled={false} raycast={() => null} renderOrder={2} />}
      {fGeo && <points geometry={fGeo} material={fMat} frustumCulled={false} raycast={() => null} renderOrder={2} />}
    </>
  );
}
