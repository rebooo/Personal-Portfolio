import * as THREE from 'three';

/**
 * Three draws every caster with one shared depth material, and works out its shader again each time a batched, an
 * instanced and a plain mesh follow one another. Meshes of the first two kinds bring their own, so nothing ever changes.
 */
export const batchedDepth = new THREE.MeshDepthMaterial();
export const instancedDepth = new THREE.MeshDepthMaterial();

/**
 * Three filters every shadowed pixel with five taps on a disc turned by per-pixel noise: ten sines and cosines each.
 * Four fixed taps, each already bilinear in hardware, give the same soft edge without the trigonometry or the grain.
 * Must run before the first material compiles.
 */
export function fewerShadowSamples() {
  const key = 'shadowmap_pars_fragment';
  const chunk = THREE.ShaderChunk[key];
  const from = chunk.indexOf('// Use IGN to rotate');
  const end = ') * 0.2;';
  const to = chunk.indexOf(end, from);
  if (from < 0 || to < 0) return;
  const tap = (x: number, y: number) => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x}, ${y} ) * radius, shadowCoord.z ) )`;
  const taps = [tap(0.27, 0.65), tap(-0.65, 0.27), tap(-0.27, -0.65), tap(0.65, -0.27)].join(' + ');
  THREE.ShaderChunk[key] = `${chunk.slice(0, from)}shadow = ( ${taps} ) * 0.25;${chunk.slice(to + end.length)}`;
}
