import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { nightFactor } from '../../state/useWorldStore';

/** Raw sRGB triplet (no colour-space conversion) so the gradient blends like a CSS gradient. */
const srgb = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  // Clip space, far plane: ignores the (orthographic) camera entirely.
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uNight;
uniform float uAspect;
uniform vec3 uDayTop;
uniform vec3 uDayMid;
uniform vec3 uDayBottom;
uniform vec3 uDayGlow;
uniform vec3 uNightTop;
uniform vec3 uNightMid;
uniform vec3 uNightBottom;
uniform vec3 uNightRim;
varying vec2 vUv;

void main() {
  float y = vUv.y;
  const float HORIZON = 0.46;

  vec3 top = mix(uDayTop, uNightTop, uNight);
  vec3 mid = mix(uDayMid, uNightMid, uNight);
  vec3 bottom = mix(uDayBottom, uNightBottom, uNight);
  vec3 col = mix(mix(bottom, mid, smoothstep(0.0, HORIZON, y)), top, smoothstep(HORIZON, 1.0, y));

  // Faint warm (day) / cool (night) glow hugging the horizon, widest in the middle of the screen.
  float band = exp(-pow((y - 0.40) / 0.2, 2.0));
  float across = 0.45 + 0.55 * (1.0 - abs(vUv.x - 0.5) * 2.0);
  vec3 glowCol = mix(uDayGlow, uNightRim, uNight);
  col = mix(col, glowCol, band * across * mix(0.1, 0.22, uNight));

  // Soft radial vignette.
  float r = length((vUv - 0.5) * vec2(uAspect, 1.0));
  col *= 1.0 - mix(0.24, 0.32, uNight) * smoothstep(0.42, 1.05, r);

  // ~1/255 interleaved-gradient dithering against banding.
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  col += (n - 0.5) / 255.0;

  gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * Screen-space sky gradient: one oversized triangle in clip space at the far plane, so it works with the
 * orthographic camera (a dome keyed on view direction would collapse to a flat colour) and never moves
 * while the world rotates.
 */
export function Sky() {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    return g;
  }, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uNight: { value: 0 },
          uAspect: { value: 1 },
          uDayTop: { value: srgb('#5c99a1') },
          uDayMid: { value: srgb('#2f5f66') },
          uDayBottom: { value: srgb('#1d3d44') },
          uDayGlow: { value: srgb('#e9c999') },
          uNightTop: { value: srgb('#070d1c') },
          uNightMid: { value: srgb('#142236') },
          uNightBottom: { value: srgb('#0a1222') },
          uNightRim: { value: srgb('#2a3d6b') },
        },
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

  useFrame((state) => {
    material.uniforms.uNight.value = nightFactor.current;
    material.uniforms.uAspect.value = state.size.width / Math.max(1, state.size.height);
  });

  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={-1000}
      frustumCulled={false}
      raycast={() => null}
    />
  );
}
