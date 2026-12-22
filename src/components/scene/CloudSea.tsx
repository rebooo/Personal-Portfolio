import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { daylight } from './daylight';
import { allLayouts } from './layout';
import { motionScale, sceneTime } from './motion';
import { skyLayers } from './skyLayers';
import { texturePass } from './pass';
import { PAINTED, airUniforms, paintedAir } from './Sky';
import { mulberry32 } from './voxel';
import { load, tiers, useQuality } from './quality';

/** The baked billows repeat every this many world units, on this many texels. */
const PATCH = 112;
const TEXELS = 256;
/** World height of a full-scale texel. */
const CREST = 4.2;

/** Tileable field of overlapping domes, big ones carrying little ones: cumulus seen from above. */
function billows() {
  const rng = mulberry32(90210);
  const h = new Float32Array(TEXELS * TEXELS);
  const unit = PATCH / TEXELS;
  const dome = (cx: number, cz: number, r: number, base: number, squash: number) => {
    const n = Math.ceil(r / unit);
    const ci = Math.round(cx / unit);
    const cj = Math.round(cz / unit);
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const d = 1 - ((i * i + j * j) * unit * unit) / (r * r);
        if (d <= 0) continue;
        const at = ((((cj + j) % TEXELS) + TEXELS) % TEXELS) * TEXELS + ((((ci + i) % TEXELS) + TEXELS) % TEXELS);
        h[at] = Math.max(h[at], base + Math.sqrt(d) * r * squash);
      }
    }
  };
  for (let n = 0; n < 150; n++) {
    const x = rng() * PATCH;
    const z = rng() * PATCH;
    const r = 3.4 + rng() ** 2 * 6;
    dome(x, z, r, -0.35, 0.34);
    // Smaller puffs budding from the shoulders.
    for (let k = 0; k < 6; k++) {
      const a = rng() * Math.PI * 2;
      const at = r * (0.25 + rng() * 0.6);
      dome(x + Math.cos(a) * at, z + Math.sin(a) * at, r * (0.24 + rng() * 0.2), Math.sqrt(1 - (at / r) ** 2) * r * 0.3 - 0.2, 0.55);
    }
  }
  const data = Uint8Array.from(h, (v) => Math.min(255, Math.max(0, (v / CREST) * 255)));
  const map = new THREE.DataTexture(data, TEXELS, TEXELS, THREE.RedFormat, THREE.UnsignedByteType);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** The three faces of a unit block a camera above can see (+x, top, +z); the shader mirrors them to face the viewer. */
function block() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, -0.5, 0);
  const all = Array.from(g.getIndex()!.array);
  g.setIndex([...all.slice(0, 6), ...all.slice(12, 18), ...all.slice(24, 30)]);
  g.deleteAttribute('uv');
  // gl_InstanceID places each block. No per-block attributes or identity matrices are needed.
  const instances = new THREE.InstancedBufferGeometry();
  instances.setAttribute('position', g.attributes.position);
  instances.setAttribute('normal', g.attributes.normal);
  instances.setIndex(g.index);
  return instances;
}

/** A swell that travels: world xz, radius, height. The whale writes it. */
export const seaGuest = new THREE.Vector4(0, 0, 1, 0);

/** World xz, radius and swell of every island root (the last slot is the travelling guest). */
function mounds(sea: number) {
  const out: THREE.Vector4[] = [];
  for (const l of allLayouts()) {
    const t = l.data.tips[0];
    if (!t) continue;
    const swell = THREE.MathUtils.clamp(0.9 - (l.bottomY - sea) * 0.2, 0.3, 1.1);
    out.push(new THREE.Vector4(l.origin[0] + t[0], l.origin[2] + t[2], 3.4, swell));
  }
  out.push(seaGuest);
  return out;
}

const F = (n: number) => n.toFixed(3);

/** Terraces that ease from one step to the next instead of popping. */
const TERRACE = /* glsl */ `
float terrace(float h) {
  h /= .4;
  float f = floor(h);
  return (f + smoothstep(.34, .66, h - f)) * .4;
}`;

/**
 * Everything the corners of one cloud block have in common, worked out once per block instead of once per corner: one
 * texel per block, laid out like the instances (`uPatch.w` to a row).
 *   first texture: height, slope of its billow (x, z), how hollow it lies
 *   second: how far its two exposed walls drop, how much taller clouds shade it, and where its row starts
 */
const FIELD = (mounds: number) => /* glsl */ `
uniform sampler2D uHeights;
uniform float uTime, uAlongX, uCell;
uniform vec4 uPatch; // first line, start of line 0, lean per line, blocks per line
uniform vec2 uMirror;
uniform vec3 uSun;
uniform vec4 uMounds[${mounds}];
layout(location = 0) out vec4 form;
layout(location = 1) out vec4 walls;
// Height and analytic gradient in a single pass over the actual island roots and the whale.
vec3 heap(vec2 c) {
  vec3 h = vec3(0.);
  for (int i = 0; i < ${mounds}; i++) {
    vec2 d = c * uCell - uMounds[i].xy;
    float inv = 1. / (uMounds[i].z * uMounds[i].z);
    float height = uMounds[i].w * exp(-dot(d, d) * inv);
    h += height * vec3(1., -2. * d * inv * uCell);
  }
  return h;
}
float roll(vec2 c) {
  c *= uCell;
  float a = textureLod(uHeights, (c + vec2(uTime * .15, -uTime * .09)) / ${F(PATCH)}, 0.).r;
  float b = textureLod(uHeights, (c.yx * .81 + vec2(31. - uTime * .06, 57. + uTime * .09)) / ${F(PATCH)}, 0.).r;
  return max(a, b * .86) * ${F(CREST)} - 1.9;
}
${TERRACE}
void main() {
  float line = uPatch.x + floor(gl_FragCoord.y);
  float start = floor(uPatch.y + line * uPatch.z);
  float along = start + floor(gl_FragCoord.x);
  vec2 cell = uAlongX > .5 ? vec2(line, along) : vec2(along, line);
  vec3 swell = heap(cell);
  float mound = swell.x;
  vec2 tilt = swell.yz;
  float raw = roll(cell) + mound;
  float e = roll(cell + vec2(1., 0.)) + mound + tilt.x, w = roll(cell - vec2(1., 0.)) + mound - tilt.x;
  float so = roll(cell + vec2(0., 1.)) + mound + tilt.y, n = roll(cell - vec2(0., 1.)) + mound - tilt.y;
  form = vec4(raw, w - e, n - so, clamp(((e + w + n + so) * .25 - raw) * 1.4, 0., 1.));
  // Only the exposed wall matters. Leave overlap for curvature of the swell and step rounding.
  float h = terrace(raw);
  float nextX = uMirror.x > 0. ? e : w;
  float nextZ = uMirror.y > 0. ? so : n;
  // Billows shade the ones behind them: look a little way towards the light for anything taller.
  vec2 towards = normalize(uSun.xz) * ${F(0.8)} / uCell;
  float climb = uSun.y / max(.05, length(uSun.xz)) * ${F(0.8)};
  walls = vec4(
    max(.05, h - terrace(nextX) + .55),
    max(.05, h - terrace(nextZ) + .55),
    max(clamp((roll(cell + towards * 2.) + mound - raw - 2. * climb) * 1.3, 0., 1.), clamp((roll(cell + towards * 4.) + mound - raw - 4. * climb) * 1.3, 0., 1.)),
    start);
}`;

/** Spare sea (world units) past every edge of the screen: billows rise, sink and stand tall. */
const SPARE = 9;

/**
 * Exactly the patch of sea the camera can see, whatever the window, zoom, tilt, bearing or pan: from under the bottom
 * edge of the screen back into the mist, and past both sides. The patch is a rotated rectangle, so its blocks are
 * counted off in lines that lean with it (`x` = the block grid's long direction for this bearing). Blocks sit at fixed
 * places in the world; only which of them are drawn changes, and only ever off-screen.
 */
function visiblePatch(camera: THREE.OrthographicCamera, size: { width: number; height: number }, level: number, cell: number, out: Patch) {
  const e = camera.matrixWorld.elements;
  const sin = Math.max(0.2, e[9]);
  const flat = Math.hypot(e[8], e[10]) || 1;
  const k = (camera.position.y - level) / sin;
  const gx = (camera.position.x - e[8] * k) / cell;
  const gz = (camera.position.z - e[10] * k) / cell;
  const tall = size.height / camera.zoom / sin / cell;
  const wide = size.width / camera.zoom / cell;
  const spare = SPARE / cell;
  // Two directions on the ground and how far the view reaches along each, in blocks.
  const back = { x: -e[8] / flat, z: -e[10] / flat, lo: -0.5 * tall - spare, hi: (airUniforms.HOR.value + 0.07 - 0.5) * tall + spare };
  const side = { x: e[0], z: e[2], lo: -0.5 * wide - spare, hi: 0.5 * wide + spare };
  // Lines run across the shorter one.
  const [p, q] = back.hi - back.lo > side.hi - side.lo ? [back, side] : [side, back];
  out.alongX = Math.abs(p.x) >= Math.abs(p.z);
  const [pm, pn, qm, qn] = out.alongX ? [p.x, p.z, q.x, q.z] : [p.z, p.x, q.z, q.x];
  const [om, on] = out.alongX ? [gx, gz] : [gz, gx];
  const first = Math.floor(om + Math.min(p.lo * pm, p.hi * pm) + Math.min(q.lo * qm, q.hi * qm));
  const lines = Math.ceil(om + Math.max(p.lo * pm, p.hi * pm) + Math.max(q.lo * qm, q.hi * qm)) - first + 1;
  out.lean = pn / pm;
  const span = qn - qm * out.lean;
  out.first = first;
  out.start = on - om * out.lean + Math.min(q.lo * span, q.hi * span) - 1;
  out.across = Math.ceil(Math.abs((q.hi - q.lo) * span)) + 3;
  out.count = lines * out.across;
}
interface Patch {
  alongX: boolean;
  first: number;
  start: number;
  lean: number;
  across: number;
  count: number;
}

/**
 * The sea of clouds the archipelago is moored in: one instanced field of blocks whose heights roll across a wrapping
 * noise map. It is real geometry, so it takes the islands' long shadows, hides their roots and gives every view a
 * middle distance. It always reaches past every edge of the screen (`visiblePatch`) and turns with the islands as one solid piece; towards
 * the horizon it dissolves, pixel by pixel, into the same air the sky is painted with. Colour comes from the shared daylight inks: lit where the key light lands, shaded where it does not.
 */
export function CloudSea() {
  const quality = useQuality();
  const gl = useThree((s) => s.gl);
  const level = skyLayers().sea;
  const patch = useRef<Patch>({ alongX: true, first: 0, start: 0, lean: 0, across: 1, count: 0 });
  const geometry = useMemo(block, []);
  const { uniforms, field } = useMemo(() => {
    const roots = mounds(level);
    const uniforms = {
      uHeights: { value: billows() },
      uCell: { value: 1 },
      uTime: { value: 0 },
      uBob: { value: 0 },
      HOR: airUniforms.HOR,
      aspect: airUniforms.aspect,
      uAir: paintedAir,
      uForm: { value: null as THREE.Texture | null },
      uWalls: { value: null as THREE.Texture | null },
      uScreen: { value: 1 },
      uPatch: { value: new THREE.Vector4() },
      uMirror: { value: new THREE.Vector2(1, 1) },
      uAlongX: { value: 1 },
      uLit: { value: daylight.lit },
      uShade: { value: daylight.shade },
      uDeep: { value: daylight.deep },
      uGlow: { value: daylight.glow },
      uKey: { value: 1 },
      uTop: { value: 1 },
      uSun: { value: daylight.dir },
      uMounds: { value: roots },
    };
    const field = texturePass(FIELD(roots.length), uniforms, { count: 2, type: THREE.HalfFloatType });
    [uniforms.uForm.value, uniforms.uWalls.value] = field.textures;
    return { uniforms, field };
  }, [level]);

  const material = useMemo(() => {
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform sampler2D uForm, uWalls;
          uniform float uAlongX, HOR, uCell, uTime, uBob;
          uniform vec4 uPatch;
          uniform vec2 uMirror;
          varying float vRise, vHollow, vShut, vTop;
          ${TERRACE}`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          /* glsl */ `
          int across = int(uPatch.w + .5);
          ivec2 texel = ivec2(gl_InstanceID % across, gl_InstanceID / across);
          vec4 form = texelFetch(uForm, texel, 0), walls = texelFetch(uWalls, texel, 0);
          float line = uPatch.x + float(texel.y), along = walls.w + float(texel.x);
          vec2 cell = uAlongX > .5 ? vec2(line, along) : vec2(along, line);
          vec3 flat3 = normal * vec3(uMirror.x, 1., uMirror.y);
          // The whole block takes the slope of the billow it belongs to, so the sea models like something round.
          vec3 slope = normalize(vec3(form.y * .75, 1.1, form.z * .75));
          vTop = flat3.y;
          vec3 objectNormal = normalize(mix(flat3, slope, flat3.y > .5 ? 1. : .35));`,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          vec4 clip = projectionMatrix * viewMatrix * vec4(cell.x * uCell, ${F(level)}, cell.y * uCell, 1.);
          float up = clip.y * .5 + .5;
          // Bob after terracing so even flat tops float smoothly. World coordinates keep the phase stable on pan.
          vec2 xz = cell * uCell;
          float phase = dot(xz, vec2(.16, .11)) + sin(dot(xz, vec2(-.09, .15)));
          float h = terrace(form.x) + uBob * sin(uTime * .48 + phase);
          vRise = form.x;
          vHollow = form.w;
          vShut = walls.z;
          vec3 transformed = position * vec3(uMirror.x, 1., uMirror.y) * vec3(uCell, normal.x > .5 ? walls.x : walls.y, uCell);
          transformed += vec3(cell.x * uCell, h, cell.y * uCell);
          // Past the far side of the mist nothing can be seen, so nothing is drawn.
          if (up > HOR + .2) transformed = vec3(0., -500., 0.);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          ${PAINTED}
          uniform sampler2D uAir;
          uniform float HOR, aspect;
          uniform vec3 uLit, uShade, uDeep, uGlow;
          uniform float uKey, uTop, uScreen;
          varying float vRise, vHollow, vShut, vTop;`,
        )
        // Mirrored faces keep the normal they were given.
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
          // The scene's lights only decide HOW lit a face is; the inks decide what that looks like.
          float key = dot(reflectedLight.directDiffuse, vec3(.333)) * PI / max(uKey, .001) / uTop;
          // Stretch the contrast to what this height of sun can give, so midday billows model as well as evening ones.
          float hi = min(1.75, .97 / uTop);
          float sunny = smoothstep(hi - mix(1.45, .58, smoothstep(.45, .8, uTop)), hi, key) * (1. - .8 * vShut);
          float lift = smoothstep(-1.9, 1.5, vRise);
          vec3 body = mix(uDeep, uShade, lift * .85 + .15);
          body = mix(body, uDeep, vHollow * .45 + (vTop < .5 ? .16 : 0.));
          vec3 ink = mix(body, uLit, sunny * mix(.3, 1., lift));
          ink += uGlow * smoothstep(1.3, 2.4, key) * .16 * (1. - vShut);
          // The far sea goes soft and pale, then becomes the air itself. The mist hangs still on screen while the clouds
          // turn beneath it, so nothing ever shrinks, pops or shows an edge.
          vec2 at = gl_FragCoord.xy / uScreen / vec2(aspect, 1.);
          if (at.y > HOR + .07) discard;   // all air from here up: leave the real sky, sun and far clouds alone
          float mist = smoothstep(HOR - .26, HOR + .07, at.y);
          outgoingLight = ink;
          if (mist > 0.) outgoingLight = mix(ink, painted(uAir, at, aspect), mist * mist * (3. - 2. * mist));
          #include <opaque_fragment>`,
        );
    };
    return m;
  }, [uniforms, level]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      uniforms.uHeights.value.dispose();
      field.dispose();
    },
    [geometry, material, uniforms, field],
  );

  useFrame(({ camera, size }) => {
    uniforms.uScreen.value = gl.domElement.height;
    const p = patch.current;
    const cell = tiers[quality].cell * (load.strained ? 1.25 : 1);
    camera.updateMatrixWorld();
    visiblePatch(camera as THREE.OrthographicCamera, size, level, cell, p);
    uniforms.uCell.value = cell;
    // Blocks show the faces turned to the camera.
    const e = camera.matrixWorld.elements;
    uniforms.uMirror.value.set(e[8] < 0 ? -1 : 1, e[10] < 0 ? -1 : 1);
    uniforms.uPatch.value.set(p.first, p.start, p.lean, p.across);
    uniforms.uAlongX.value = p.alongX ? 1 : 0;
    geometry.instanceCount = p.count;
    if (import.meta.env.DEV) (window as unknown as { __sea?: number }).__sea = p.count;
    uniforms.uTime.value = sceneTime.current;
    uniforms.uBob.value = 0.1 * motionScale.current;
    uniforms.uKey.value = Math.max(0.35, (daylight.sunI * (daylight.sun.r + daylight.sun.g + daylight.sun.b)) / 3);
    uniforms.uTop.value = Math.max(0.12, daylight.dir.y);
    field.render(gl, p.across, p.count / p.across);
  });

  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={2}
      position={[0, level, 0]}
      receiveShadow
      frustumCulled={false}
      raycast={() => null}
    />
  );
}
