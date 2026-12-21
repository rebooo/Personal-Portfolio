import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useWorldStore } from '../../state/useWorldStore';
import { getReducedMotion } from '../../hooks/useReducedMotion';
import { daylight } from './daylight';
import { sceneTime } from './motion';
import { mulberry32 } from './voxel';

const W = 768;
const H = 200;
/**
 * Screen height (0..1 from the bottom) where the cloud sea gives way to the painted distance. It rises when a letter
 * covers the lower half of a phone, so the island above it still has a sea to stand in.
 */
export const horizon = { value: 0.6 };
const HORIZON_OPEN = 0.6;
const HORIZON_SHEET = 0.8;

/**
 * Two painted strips that wrap all the way round, one brush-sized square per texel:
 *   upper half: far cumulus towers and lost islands; lower half: the bank of cloud right on the horizon.
 * Red = cloud, green = how much light it catches, blue = rock.
 */
function paint() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H * 2);
  const rng = mulberry32(6120);
  const rect = (x: number, y: number, w: number, h: number, ink: string) => {
    ctx.fillStyle = ink;
    // Wrap both ways, so the strip has no seam.
    for (const o of [-W, 0, W]) ctx.fillRect(Math.round(x) + o, Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  };
  const puff = (x: number, y: number, rx: number, ry: number, ink: string) => {
    for (let j = 0; j < ry; j += 2) {
      const half = rx * Math.sqrt(1 - (j / ry) ** 2);
      rect(x - half, y - j - 2, 2 * half, 2, ink);
    }
  };
  const ball = (x: number, y: number, r: number, ink: string) => {
    for (let j = -r; j < r; j += 2) {
      const half = Math.sqrt(Math.max(0, r * r - j * j));
      rect(x - half, y + j, half * 2, 2, ink);
    }
  };
  /** A cumulus: a heap of balls, back to front and top to bottom, each lit on its crown and shaded in its lap. */
  const cumulus = (x: number, y: number, w: number, tall: number) => {
    const balls = Array.from({ length: 12 + Math.floor((w * tall) / 260) }, () => {
      const up = rng() ** 1.25;
      const spread = Math.sqrt(1 - up * 0.96);
      return { x: x + (rng() * 2 - 1) * w * spread, y: y - up * tall, r: Math.max(5, w * (0.17 + rng() * 0.12) * (1 - up * 0.42)) };
    }).sort((a, b) => a.y - b.y);
    for (const b of balls) {
      ball(b.x, b.y, b.r, '#ffff00');
      ball(b.x - b.r * 0.1, b.y + b.r * 0.3, b.r * 0.88, '#ffb400');
      ball(b.x - b.r * 0.16, b.y + b.r * 0.62, b.r * 0.72, '#ff6a00');
    }
    puff(x, y, w * 1.05, Math.min(tall * 0.3, 16), '#ff6a00');
  };
  /** A lost island: a crooked rock under a flat green, sometimes with a ruined tower. */
  const isle = (x: number, y: number, r: number) => {
    for (let c = -r; c <= r; c += 2) {
      const e = 1 - Math.abs(c) / r;
      rect(x + c, y - 2 - Math.floor(e * 2 + rng() * 2) * 2, 2, 6 + r * 1.9 * e ** 1.5 + rng() * 5, '#0000ff');
    }
    if (r > 9) {
      rect(x + 2, y - 18, 4, 16, '#0000ff');
      rect(x + 1, y - 20, 6, 3, '#0000ff');
    } else rect(x - 1, y - 9, 2, 6, '#0000ff');
  };
  for (const [x, w, h] of [[62, 66, 64], [214, 44, 30], [338, 78, 78], [474, 40, 34], [588, 84, 58], [710, 38, 42]]) cumulus(x, H - 2, w, h);
  for (const [x, y, r] of [[148, 150, 11], [268, 138, 8], [420, 142, 13], [520, 156, 8], [668, 140, 10]]) isle(x, y, r);
  for (let n = 0; n < 26; n++) rect(rng() * W, 10 + rng() * 120, 8 + rng() * 34, 2, '#5cc000');
  for (let n = 0; n < 17; n++) cumulus((n / 17) * W + rng() * 26, H * 2 - 2, 30 + rng() * 34, 12 + rng() * 24);

  const map = new THREE.CanvasTexture(canvas);
  map.minFilter = map.magFilter = THREE.NearestFilter;
  map.wrapS = THREE.RepeatWrapping;
  map.generateMipmaps = false;
  return map;
}

/**
 * The open air behind everything (gradient plus the light around the sun), as a function of screen position. The cloud
 * sea fades into exactly this, so there is no edge where one ends and the other begins.
 */
export const AIR = /* glsl */ `
uniform float HOR, moon, orb, aspect;
uniform vec2 sunAt;
uniform vec3 zenith, mid, low, hor, discC, glowC;
const float ROWS = 270.;
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056,.00583715)))); }
vec2 brush(vec2 uv) { return floor(uv * vec2(aspect, 1.) * ROWS) + .5; }
float haloAt(vec2 uv) { return exp(-length((uv - sunAt) * vec2(aspect, 1.)) / min(.05, aspect * .07) * .42); }
/** 1 inside the sun, or inside the lit part of the moon. */
float discAt(vec2 uv) {
  vec2 d = (uv - sunAt) * vec2(aspect, 1.);
  float R = min(.05, aspect * .07);
  return (1. - step(R, length(d))) * (1. - moon * (1. - step(R * .9, length(d - vec2(.42, .32) * R)))) * orb;
}
vec3 air(vec2 px) {
  vec2 uv = px / ROWS / vec2(aspect, 1.);
  float yd = (uv.y - HOR) / (1. - HOR) + (hash(px) - .5) * .035;
  vec3 col = mix(hor, low, smoothstep(-.06, .26, yd));
  col = mix(col, mid, smoothstep(.16, .62, yd));
  col = mix(col, zenith, smoothstep(.5, 1.15, yd));
  float halo = haloAt(uv);
  col = mix(col, glowC, halo * mix(.62, .4, moon) * orb);
  // Part of the air, so a low sun sinks into the mist instead of being cut off by the sea.
  return mix(col + discC * pow(halo, 3.1) * .32 * orb, discC, discAt(uv));
}`;
/** Uniforms `AIR` needs, shared by reference between the sky and the sea. */
export const airUniforms = {
  HOR: horizon,
  moon: { value: 0 },
  orb: { value: 1 },
  aspect: { value: 1 },
  sunAt: { value: new THREE.Vector2(0.8, 0.8) },
  zenith: { value: daylight.zenith },
  mid: { value: daylight.mid },
  low: { value: daylight.low },
  hor: { value: daylight.horizon },
  discC: { value: daylight.disc },
  glowC: { value: daylight.glow },
};

const airKeys = Object.keys(airUniforms) as (keyof typeof airUniforms)[];

const fragment = /* glsl */ `
${AIR}
uniform float stars, time;
uniform sampler2D atlas;
uniform vec3 lit, shade;
varying vec2 vUv;
void main() {
  vec2 px = brush(vUv);
  vec2 uv = px / ROWS / vec2(aspect, 1.);
  float y = (uv.y - HOR) / (1. - HOR);           // 0 at the horizon, 1 at the top

  vec3 col = air(px);

  if (stars > 0.) {
    // Stars, with the odd four-pointed one.
    vec2 st = px / 13.;
    float v = hash(floor(st));
    vec2 ray = abs(fract(st) * 13. - vec2(2. + floor(fract(v * 84.) * 9.), 2. + floor(fract(v * 412.) * 9.)) - .5);
    float star = step(max(ray.x, ray.y), .1) + step(.964, v) * step(min(ray.x, ray.y), .1) * step(max(ray.x, ray.y), 1.1);
    col += stars * smoothstep(.02, .5, y) * step(.55, v) * (.55 + .3 * sin(time * 1.65 + v * 64.)) * star * (1. - discAt(uv));
    // A meteor now and then.
    float phase = mod(time + 5., 23.);
    vec2 meteor = px / ROWS - vec2(aspect * .3 + phase * .32, .97 - phase * .16);
    float tail = smoothstep(-.14, 0., meteor.x) * step(meteor.x, 0.) * (1. - smoothstep(.001, .0045, abs(meteor.y + meteor.x * .5)));
    col += vec3(.8, .91, 1.) * max(0., stars - .4) * 1.6 * tail * smoothstep(0., .22, phase) * (1. - smoothstep(.54, .85, phase));
  }

  float halo = haloAt(uv);
  float disc = discAt(uv);

  // Two painted strips of far-off cloud. They keep still when the visitor turns the islands and only drift with the
  // wind: one steady thing to rest the eyes on. Their feet stand in the mist that swallows the sea.
  float reach = ROWS / ${W.toFixed(1)};
  float mist = smoothstep(HOR + .07, HOR + .17, uv.y);
  vec2 far = vec2(uv.x * aspect * reach + .07 + time * .0003, (uv.y - HOR + .015) * ROWS / ${H.toFixed(1)});
  vec2 near = vec2(uv.x * aspect * reach + .3 + time * .0006, (uv.y - HOR + .02) * ROWS / ${H.toFixed(1)});
  float warm = halo * orb;
  vec3 base = col;
  if (far.y > .03 && far.y < .97) {
    vec3 ink = texture2D(atlas, vec2(far.x, .5 + far.y * .5)).rgb;
    col = mix(col, mix(shade, low, .35), ink.b * .42 * (1. - disc));
    vec3 c = mix(mix(shade, low, .45), mix(lit, hor, .25), ink.g) + glowC * warm * .35 * ink.g;
    col = mix(col, c, ink.r * mix(.5, .86, smoothstep(.35, .0, far.y)) * mix(.72, 1., ink.g));
  }
  if (near.y > .03 && near.y < .97) {
    vec3 ink = texture2D(atlas, vec2(near.x, near.y * .5)).rgb;
    vec3 c = mix(shade, lit, ink.g) + glowC * warm * .3 * ink.g;
    col = mix(col, mix(c, low, .12), ink.r * .85);
  }
  col = mix(base, col, mist);
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`;

export function Sky() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      ...airUniforms,
      atlas: { value: paint() },
      stars: { value: 0 },
      time: { value: 0 },
      lit: { value: daylight.lit },
      shade: { value: daylight.shade },
    }),
    [],
  );
  useEffect(() => () => uniforms.atlas.value.dispose(), [uniforms]);
  useFrame(({ size }, dt) => {
    const u = material.current?.uniforms;
    if (!u) return;
    const sheet = useWorldStore.getState().selectedId !== null && size.width < 768 && (size.height > 570 || size.width <= size.height);
    horizon.value = getReducedMotion() ? (sheet ? HORIZON_SHEET : HORIZON_OPEN) : THREE.MathUtils.damp(horizon.value, sheet ? HORIZON_SHEET : HORIZON_OPEN, 5, Math.min(dt, 0.1));
    const aspect = size.width / Math.max(1, size.height);
    airUniforms.aspect.value = aspect;
    u.time.value = sceneTime.current;
    airUniforms.moon.value = daylight.moon;
    airUniforms.orb.value = daylight.orb;
    u.stars.value = daylight.stars;
    // The disc hangs on the side the light comes from in the opening view, and stays there: it moves with the hour,
    // never with the camera.
    const narrow = aspect < 0.9;
    const x = 0.5 + Math.sin((daylight.az - 24) * (Math.PI / 180)) * (narrow ? 0.36 : 0.4);
    airUniforms.sunAt.value.set(x, horizon.value + 0.02 + (daylight.el / 90) * (narrow ? 0.36 : 0.5) * ((1 - horizon.value) / 0.4));
    // Shader materials may hold their own copies; keep them pointing at the shared values.
    for (const key of airKeys) u[key].value = airUniforms[key].value;
    u.lit.value = daylight.lit;
    u.shade.value = daylight.shade;
  });
  // Draw at far depth after the opaque world, so covered pixels skip the sky shader.
  return (
    <mesh renderOrder={1000} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={material}
        uniforms={uniforms}
        depthWrite={false}
        toneMapped={false}
        vertexShader="varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }"
        fragmentShader={fragment}
      />
    </mesh>
  );
}
