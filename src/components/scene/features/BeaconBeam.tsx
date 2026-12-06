import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { nightFactor } from '../../../state/useWorldStore';
import { motionScale, sceneTime } from '../motion';
import type { Vec3 } from '../voxel';

/** Beam height: well above the clouds (y ≈ 5–9) – it fades out long before the top. */
const H = 22;
const CORE_R = 0.125; // 0.25 wide
const HALO_R = 0.45; // 0.9 wide
const PULSE_PERIOD = 3; // s
const MOTE_COUNT = 8;
const MOTE_RANGE = 15;

const BEAM_VERT = /* glsl */ `
attribute float aLayer;
varying float vH;
varying float vLayer;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  vH = position.y / ${H.toFixed(1)};
  vLayer = aLayer;
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform float uMotion;
varying float vH;
varying float vLayer;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  float h = clamp(vH, 0.0, 1.0);
  // View-space facing: 1 in the middle of the column, 0 at its silhouette => soft round profile
  // from every azimuth (the camera is orthographic, so this is constant per fragment ray).
  float facing = abs(normalize(vNormal).z);
  float profile = mix(pow(facing, 0.7), pow(facing, 1.5), vLayer);

  float along = smoothstep(0.0, 0.05, h) * pow(1.0 - h, 1.4);

  float pulse = 1.0 + 0.15 * uMotion * sin(uTime * ${((Math.PI * 2) / PULSE_PERIOD).toFixed(4)});
  // Slow rising stripes in the core only (barely there).
  float stripe = mix(1.0, 0.88 + 0.12 * sin(vUv.x * 12.566 + h * 30.0 - uTime * 1.4), 1.0 - vLayer);

  float strength = mix(mix(0.42, 0.95, uNight), mix(0.22, 0.62, uNight), vLayer);
  vec3 col = mix(vec3(0.86, 0.98, 1.0), vec3(0.42, 0.87, 1.0), vLayer);
  float a = strength * profile * along * pulse * stripe;
  gl_FragColor = vec4(col, a);
}
`;

const MOTE_VERT = /* glsl */ `
attribute vec4 aRnd; // x: angle, y: radius, z: speed, w: phase
uniform float uTime;
uniform float uNight;
uniform float uZoom;
uniform float uDpr;
uniform float uMotion;
varying float vAlpha;
void main() {
  float cyc = fract(uTime * aRnd.z * ${(1 / MOTE_RANGE).toFixed(4)} + aRnd.w);
  float y = 0.2 + cyc * ${MOTE_RANGE.toFixed(1)};
  float ang = aRnd.x + uTime * 0.25 * uMotion;
  float r = aRnd.y * (1.0 + 0.15 * sin(uTime * 0.7 + aRnd.w * 20.0) * uMotion);
  vec3 p = vec3(cos(ang) * r, y, sin(ang) * r);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vAlpha = smoothstep(0.0, 0.08, cyc) * pow(1.0 - cyc, 1.5) * mix(0.55, 1.0, uNight);
  gl_PointSize = max(1.5, 0.075 * uZoom * uDpr);
}
`;

const MOTE_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  gl_FragColor = vec4(0.82, 0.97, 1.0, vAlpha * a * a);
}
`;

function setCommon(u: Record<string, THREE.IUniform>, t: number, n: number, ms: number) {
  u.uTime.value = t;
  u.uNight.value = n;
  u.uMotion.value = ms;
}

function buildBeamGeometry() {
  const make = (r: number, seg: number, layer: number) => {
    const g = new THREE.CylinderGeometry(r, r, H, seg, 1, true);
    g.translate(0, H / 2, 0);
    g.setAttribute('aLayer', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(layer), 1));
    return g;
  };
  const core = make(CORE_R, 16, 0);
  const halo = make(HALO_R, 28, 1);
  const merged = mergeGeometries([core, halo], false);
  core.dispose();
  halo.dispose();
  return merged;
}

/**
 * Minecraft-style vertical light beam: bright core + soft halo (ONE additive mesh, cylindrical so it reads from
 * every azimuth), a few motes rising along it (ONE Points) and a cyan point light at the base that tints the stone
 * at night. `position` is the beam base (chunk-local); nothing here is raycastable or casts shadows.
 */
export function BeaconBeam({ position }: { position: Vec3 }) {
  const light = useRef<THREE.PointLight>(null);

  const beamGeo = useMemo(buildBeamGeometry, []);
  const beamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uMotion: { value: 1 } },
      }),
    [],
  );

  const moteGeo = useMemo(() => {
    const pos = new Float32Array(MOTE_COUNT * 3); // placeholder: positions are computed in the shader
    const rnd = new Float32Array(MOTE_COUNT * 4);
    for (let i = 0; i < MOTE_COUNT; i++) {
      rnd[i * 4] = (i / MOTE_COUNT) * Math.PI * 2 + i * 0.7;
      rnd[i * 4 + 1] = 0.05 + ((i * 37) % 10) * 0.012;
      rnd[i * 4 + 2] = 0.55 + ((i * 53) % 10) * 0.05; // 0.55 – 1.0 units/s
      rnd[i * 4 + 3] = (i * 0.6180339) % 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
    return g;
  }, []);
  const moteMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uTime: { value: 0 },
          uNight: { value: 0 },
          uZoom: { value: 80 },
          uDpr: { value: 1 },
          uMotion: { value: 1 },
        },
      }),
    [],
  );

  useEffect(
    () => () => {
      beamGeo.dispose();
      beamMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
    },
    [beamGeo, beamMat, moteGeo, moteMat],
  );

  useFrame((state) => {
    const t = sceneTime.current;
    const n = nightFactor.current;
    const ms = motionScale.current;
    setCommon(beamMat.uniforms, t, n, ms);
    setCommon(moteMat.uniforms, t, n, ms);
    moteMat.uniforms.uZoom.value = (state.camera as THREE.OrthographicCamera).zoom;
    moteMat.uniforms.uDpr.value = state.gl.getPixelRatio();
    if (light.current) {
      const pulse = 1 + 0.15 * ms * Math.sin(t * ((Math.PI * 2) / PULSE_PERIOD));
      light.current.intensity = (0.5 + 11 * n) * pulse;
    }
  });

  return (
    <group position={position}>
      <mesh geometry={beamGeo} material={beamMat} frustumCulled={false} raycast={() => null} />
      <points geometry={moteGeo} material={moteMat} frustumCulled={false} raycast={() => null} />
      <pointLight ref={light} position={[0, 0.3, 0]} color="#7fdcff" intensity={0.5} distance={7} decay={2} />
    </group>
  );
}
