import { sceneExtents } from './layout';

/** Height of the cloud sea (world units). Islands ride above it; their deepest roots reach under. */
export const SEA_LEVEL = -5.35;

/**
 * Altitude layers of the sky, derived from the REAL extents of the generated archipelago (per-chunk elevation, tallest
 * surface, deepest underside tip) so clouds and birds keep clear of the islands whatever the data is.
 *
 *   birds         ─ above everything
 *   islands
 *   cloud sea     ─ around the island roots (`CloudSea.tsx`)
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
    birds: top + 5.6,
    /** Mean surface of the cloud sea: the island roots dip into it. */
    sea: SEA_LEVEL,
  };
}
