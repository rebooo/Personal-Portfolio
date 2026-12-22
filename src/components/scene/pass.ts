import * as THREE from 'three';

/** Runs a fragment shader once per texel of a small texture, so work many pixels or vertices share is done once. */
export function texturePass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, options: THREE.RenderTargetOptions) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    depthBuffer: false,
    ...options,
  });
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `precision highp float; precision highp int; precision highp sampler2D;\n${fragmentShader}`,
  });
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(triangle, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  scene.add(mesh);
  const camera = new THREE.Camera();
  return {
    textures: target.textures,
    /** Fill the first `width` × `height` texels, growing the texture when it is too small. */
    render(gl: THREE.WebGLRenderer, width: number, height: number) {
      if (target.width < width || target.height < height) {
        const roomy = (n: number, now: number) => Math.max(now, Math.ceil(n / 32) * 32);
        target.setSize(roomy(width, target.width), roomy(height, target.height));
      }
      target.viewport.set(0, 0, width, height);
      const previous = gl.getRenderTarget();
      const clear = gl.autoClear;
      gl.autoClear = false;
      gl.setRenderTarget(target);
      gl.render(scene, camera);
      gl.setRenderTarget(previous);
      gl.autoClear = clear;
    },
    dispose() {
      target.dispose();
      material.dispose();
      triangle.dispose();
    },
  };
}
