import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../state/useWorldStore';
import { sceneTime } from './motion';
import { mulberry32 } from './voxel';

// A painted horizon in four inks. One texel is a brush-sized square, independent of device DPR.
// The green channel carries light, red is the cloud silhouette, blue the distant rock spires.
function horizon() {
  const canvas = document.createElement('canvas');
  const w = canvas.width = 640, h = canvas.height = 240;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(2340);
  const rect = (x: number, y: number, width: number, height: number, ink: string) => {
    ctx.fillStyle = ink;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
  };
  rect(0, 0, w, h, '#000');
  // Faraway needles of rock, capped with windswept pines.
  for (const [x, y, size] of [[82, 130, 10], [116, 110, 16], [144, 148, 9], [232, 157, 10],
    [426, 149, 13], [485, 122, 9], [541, 102, 16], [566, 135, 12], [606, 152, 7]]) {
    for (let col = -size; col <= size; col += 2) {
      const start = y + Math.floor(Math.abs(col) / 4) * 2 + Math.floor(rng() * 4);
      rect(x + col, start, 2, size * 2.4 + rng() * 5 - Math.abs(col) * 1.85, col < 2 ? '#000081' : '#0000ad');
      if (rng() < 0.48) {
        const d = 2 + Math.floor(rng() * 4);
        rect(x + col, start - d, 1, d, '#00009f');
        rect(x + col - 1, start - 2, 3, 3, '#00009f');
      }
    }
  }
  // Build scalloped banks out of overlapping, stepped lobes. The illuminated rims
  // are thinner on the shadow side, so the light agrees with the sun.
  function puff(x: number, y: number, rx: number, ry: number, ink: string) {
    for (let j = 0; j < ry; j++) {
      const span = rx * Math.sqrt(1 - (j / ry) ** 2);
      const step = j > 12 ? 2 : 1;
      rect(x - span, y - j, 2 * span, step, ink);
    }
  }
  function bank(x: number, y: number, size: number, bright: boolean) {
    const top = bright ? '#fffe00' : '#caff00';
    const shadow = bright ? '#ff9500' : '#bdad00';
    const lobes = [[0, .32, .34], [-.34, .24, .21], [.29, .21, .23],
      [-.59, .18, .14], [.50, .22, .11], [.74, .21, .065], [-.79, .17, .047]];
    for (const [dx, rx, ry] of lobes) {
      const r = size * ry * (0.9 + rng() * 0.45);
      puff(x + dx * size, y, rx * size, r, top);
    }
    for (const [dx, rx, ry] of lobes) {
      puff(x + (dx - .035) * size, y, rx * size * .92, ry * size * (.48 + rng() * .28), shadow);
    }
    for (let j = 0; j < 6; j++) rect(x + (rng() - 0.7) * size * 2, y + rng() * 5, size * rng() * 0.46, 1, top);
  }
  for (let i = 0; i < 50; i++) {
    const x = rng() * w, y = 28 + rng() * 116;
    rect(x, y, 6 + rng() * 25, 1, '#41ff00');
    rect(x + 4, y - 1, 3 + rng() * 10, 1, '#37ff00');
  }
  for (const [x, y, s] of [[106, 87, 36], [169, 60, 21], [463, 77, 33], [534, 65, 49],
    [51, 157, 76], [149, 175, 83], [203, 195, 64], [353, 207, 90], [489, 177, 60], [587, 154, 89]]) bank(x, y, s, false);
  for (const [x, y, s] of [[32, 198, 126], [127, 210, 87], [178, 212, 48], [215, 233, 83], [265, 246, 73],
    [340, 251, 75], [411, 241, 84], [472, 218, 60], [529, 202, 87], [622, 184, 126]]) bank(x, y, s, true);
  const map = new THREE.CanvasTexture(canvas);
  map.minFilter = map.magFilter = THREE.NearestFilter;
  map.generateMipmaps = false;
  return map;
}

const fragment = /* glsl */ `
uniform float night, aspect, time, drift;
uniform sampler2D atlas;
varying vec2 uvSky;
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056,.00583715)))); }
void main() {
  vec2 uv = uvSky;
  float y = uv.y;
  vec3 day = mix(vec3(1.,.91,.745),vec3(.53,.84,.93),smoothstep(.08,.59,y));
  day = mix(day,vec3(.205,.535,.83),smoothstep(.50,1.1,y));
  vec3 dusk = mix(vec3(.66,.46,.68),vec3(.19,.29,.57),smoothstep(.02,.53,y));
  dusk = mix(dusk,vec3(.036,.073,.202),smoothstep(.37,.99,y));
  vec3 col = mix(day,dusk,night);
  vec2 scale = vec2(aspect,1.);
  vec2 px = floor(uv*scale*265.)+.5;
  vec2 st = px / 13.;
  float v = hash(floor(st));
  vec2 ray = abs(fract(st)*13.-vec2(2.+floor(fract(v*84.)*9.),2.+floor(fract(v*412.)*9.))-.5);
  float star = step(max(ray.x,ray.y),.1) + step(.964,v)*step(min(ray.x,ray.y),.1)*step(max(ray.x,ray.y),1.1);
  col += night * smoothstep(.18,.63,y) * step(.59,v) * (.56+.24*sin(time*1.65+v*64.)) * star;
  // A short meteor crosses the upper sky occasionally, in stepped pixels.
  float phase = mod(time + 5., 23.);
  vec2 meteor = px / 265. - vec2(aspect * .25 + phase * .32, .92 - phase * .16);
  float tail = smoothstep(-.14, .0, meteor.x) * step(meteor.x, .0);
  float thin = 1. - smoothstep(.001, .0045, abs(meteor.y + meteor.x * .5));
  col += vec3(.8,.91,1.) * night * tail * thin * smoothstep(.0,.22,phase) * (1. - smoothstep(.54,.85,phase));
  vec2 sun = (uv - vec2(.808,aspect<.9 ? .769 : .784))*scale;
  float radius = min(.052,aspect*.073);
  vec2 d = (floor(sun*265.)+.5)/265.;
  float glow = exp(-length(sun)/radius*.67);
  col += mix(vec3(.52,.32,.1),vec3(.23,.32,.56),night)*glow;
  float disc = 1.-step(radius,length(d));
  float bite = 1.-step(radius*.90,length(d-vec2(.42,.32)*radius));
  col = mix(col,mix(vec3(1.,.98,.82),vec3(.91,.96,1.),night),disc*(1.-night*bite));
  vec2 horizonUV = vec2(.5+(uv.x-.5)*min(.95,aspect*.375)+drift+.009*sin(time*.032),y);
  vec3 ink = texture2D(atlas,horizonUV).rgb;
  col = mix(col, mix(vec3(.275,.57,.765),vec3(.11,.13,.36),night),ink.b*.65);
  vec3 cloud = mix(mix(vec3(.38,.70,.96), vec3(1.,.99,.91),ink.g),
                   mix(vec3(.10,.14,.33),vec3(.45,.51,.80),ink.g),night);
  col = mix(col,cloud,ink.r*mix(.78,.94,smoothstep(.15,.45,y)));
  col += (hash(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor = vec4(col,1.);
}`;

export function Sky() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    atlas: { value: horizon() }, night: { value: 0 }, aspect: { value: 1 },
    time: { value: 0 }, drift: { value: 0 },
  }), []);
  useEffect(() => () => uniforms.atlas.value.dispose(), [uniforms]);
  useFrame(({ size, camera }) => {
    if (!material.current) return;
    const uniforms = material.current.uniforms;
    uniforms.night.value = nightFactor.current;
    uniforms.aspect.value = size.width / Math.max(1, size.height);
    uniforms.time.value = sceneTime.current;
    uniforms.drift.value = camera.matrixWorld.elements[8] * 0.024;
  });
  return (
    <mesh renderOrder={-1000} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial ref={material} uniforms={uniforms} depthTest={false} depthWrite={false} toneMapped={false}
        vertexShader="varying vec2 uvSky; void main(){ uvSky = uv; gl_Position = vec4(position.xy,1.,1.); }"
        fragmentShader={fragment} />
    </mesh>
  );
}
