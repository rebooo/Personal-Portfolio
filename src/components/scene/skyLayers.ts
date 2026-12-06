import { sceneExtents } from './layout';

/**
 * Altitude layers of the sky, derived from the REAL extents of the generated archipelago (per-chunk elevation, tallest
 * surface, deepest underside tip) so clouds and birds keep clear of the islands whatever the data is.
 *
 *   high clouds   ─ well above everything (a soft ceiling, fades in when zooming out)
 *   birds         ─ above the near clouds
 *   near clouds   ─ just above the tallest surface
 *   islands
 *   low clouds    ─ well below the deepest tip (the "sea of clouds" seen when zoomed out)
 */
export function skyLayers() {
  const e = sceneExtents();
  // Islands bob (±0.12) and lift on hover (+0.15).
  const top = e.top + 0.35;
  const bottom = e.bottom - 0.35;
  return {
    top,
    bottom,
    radius: e.radius,
    cx: e.cx,
    cz: e.cz,
    near: [top + 1.0, top + 3.0] as [number, number],
    birds: top + 5.6,
    high: [top + 9.5, top + 16.5] as [number, number],
    low: [bottom - 19, bottom - 9] as [number, number],
  };
}
