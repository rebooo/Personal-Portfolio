/** Sorts WebGL renderer names. Kept apart from the scene so the page shell can use it without loading three. */
export type Graphics = 'software' | 'weak' | 'integrated' | 'strong' | 'default';

export function classifyGraphics(renderer: string): Graphics {
  if (/swiftshader|llvmpipe|software rasterizer|microsoft basic render/i.test(renderer)) return 'software';
  if (/adreno \(tm\) ([345]\d\d|6[01]\d)\b|mali-(4|t|g3|g5[0-2])|powervr.*(sgx|ge\d)/i.test(renderer)) return 'weak';
  if (/nvidia|geforce|radeon (rx|pro)|apple m\d/i.test(renderer)) return 'strong';
  if (/intel|radeon\(tm\) graphics/i.test(renderer)) return 'integrated';
  return 'default';
}
