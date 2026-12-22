import { linearRGB, type Land } from './mesher';
import type { Feature, Vec3 } from './voxel';

/**
 * The lamps of an island, for baking their light into its mesh. Real point lights cost every lit pixel of the whole
 * scene on every frame, so only the `high` tier has them; everyone else gets the same warm pools at night for free.
 * Colours, reach and strength mirror the `pointLight`s in `features/Props.tsx` and `features/Lamp.tsx`.
 */
interface Lamp {
  p: Vec3;
  color: number;
  power: number;
  reach: number;
  decay: number;
}

function lampsOf(features: Feature[]): Lamp[] {
  return features.flatMap((f): Lamp[] => {
    switch (f.kind) {
      case 'campfire':
        return [{ p: [f.pos[0], f.pos[1] + 0.7, f.pos[2]], color: 0xff9a3c, power: 6, reach: 6, decay: 2 }];
      case 'lantern':
        return [{ p: [f.pos[0], f.pos[1] + 1.1, f.pos[2]], color: 0xffc46b, power: 7, reach: 6, decay: 2 }];
      case 'furnaceGlow':
        return [{ p: [f.pos[0] + Math.sin(f.rotY) * 0.5, f.pos[1] + 0.1, f.pos[2] + Math.cos(f.rotY) * 0.5], color: 0xff8a3a, power: 4.75, reach: 5, decay: 2 }];
      case 'lamp':
        return [{ p: f.pos, color: 0xffd68a, power: 16.5, reach: 9, decay: 1.8 }];
      default:
        return [];
    }
  });
}

/** Baked light is stored as a fraction of this. */
export const LAMP_RANGE = 3;

export function lampBaker(features: Feature[]): Land['lampAt'] {
  const lamps = lampsOf(features).map((l) => ({ ...l, rgb: linearRGB(l.color) }));
  const unorm = (v: number) => Math.round(Math.min(1, v) * 65535);
  return (out, x, y, z, nx, ny, nz) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (const l of lamps) {
      const dx = l.p[0] - x;
      const dy = l.p[1] - y;
      const dz = l.p[2] - z;
      const facing = dx * nx + dy * ny + dz * nz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (facing <= 0 || d2 >= l.reach * l.reach) continue;
      const d = Math.max(Math.sqrt(d2), 1e-3);
      const light = ((facing / d) * l.power * (1 - (d / l.reach) ** 4) ** 2) / Math.max(d ** l.decay, 0.01) / Math.PI / LAMP_RANGE;
      r += l.rgb[0] * light;
      g += l.rgb[1] * light;
      b += l.rgb[2] * light;
    }
    out.push(unorm(r), unorm(g), unorm(b));
  };
}
