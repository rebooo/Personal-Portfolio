# 3D scene

| Job | Files |
| --- | --- |
| Camera, follow mode | `CameraRig.tsx`, `occlusion.ts` |
| Light, time of day | `daylight.ts`, `Lighting.tsx`, `lamps.ts`, `shadows.ts` |
| Sky and sea | `Sky.tsx`, `CloudSea.tsx`, `skyLayers.ts`, `pass.ts` |
| Startup and quality tiers | `WorldCanvas.tsx`, `prebuild.ts`, `warmup.ts`, `quality.tsx`, `graphics.ts`, `breathe.ts` |
| Island geometry | `voxel.ts`, `mesher.ts`, `islandMesh.ts`, `BiomeGeometry.tsx`, `VoxelMeshes.tsx`, `layout.ts` |
| One island on the map, its pins | `ChunkTile.tsx`, `GlbChunk.tsx`, `MapPins.tsx` (see [ui/AGENTS.md](../ui/AGENTS.md)) |
| Bridges | `Bridges.tsx`; links come from `src/data/loadChunks.ts` |
| Ambient life and weather | `Whale.tsx`, `CloudKoi.tsx`, `Birds.tsx`, `Runner.tsx`, `PostBalloon.tsx`, `Drift.tsx`, `Debris.tsx`, `AmbientMotes.tsx`, `Vines.tsx`, `LavaEmbers.tsx` |
| Shared clock, reduced motion | `motion.ts` |
| Renderer internals in dev (`window.__world`) | `DevProbe.tsx` |
| Articulated figures | `FigureBatches.tsx`, `features/Figure.tsx` |
| Terrain styles | `biomes/` (README “Add a biome”) |
| Small objects on islands | `props/index.ts` |
| Characters and animated details | `features/` ([its own AGENTS.md](features/AGENTS.md)) |

## Rendering and performance

- `prebuild.ts` generates and meshes one island per task before the scene mounts, and `islandMesh.ts` caches the result. `Stages` in `WorldCanvas.tsx` then mounts one child per task, keeping `useFrame` order. `warmup.ts` holds drawing (by wrapping Fiber's `advance`) until every shader is linked, for at most two seconds. Mark a mesh that is never drawn with `userData.unseen`. After adding a material, check that `gl.info.programs.length` does not grow after the map opens.
- `CameraRig` must leave the camera's matrices current at the end of its frame: pins, Boo and island culling project through them. `lookAt` alone leaves them one frame behind.
- `quality.tsx` picks one of five render tiers at startup and advances Fiber manually in seconds. A tier never changes during a visit, because swapping lights, shadows or materials recompiles every shader. Shed load through `load` (resolution first), read inside frame loops. Do not judge iPhones by core count: Safari reports at most four. Store changes and input wake the scene. Async visuals that finish loading while asleep should dispatch `map-loaded`. The DOM stays at native resolution.
- Below `high`, `LandMesh` draws a whole island in one call: anything static goes in as boxes with a `KIND` (`mesher.ts`), and lamplight is baked by `lamps.ts`. A new lamp needs an entry there, a new glowing static prop one in `stillLamps` (`features/Props.tsx`). `high` keeps separate meshes and real point lights, so check both.
- `pass.ts` runs per-texel work: `Sky.tsx` paints its brush strokes and `CloudSea.tsx` its block heights into small textures that the visible shaders only look up.
- `FigureBatches.tsx` collects `PieceMesh` poses after world matrices update. Use `Part` for new articulated figures and keep custom unbatched shaders separate. Do not share one material between batched and ordinary meshes, and give new batched or instanced shadow casters the depth materials in `shadows.ts`; otherwise Three looks the shader up again every frame.
- Run `npm run profile` with local Chrome for instrumented production measurements. See [PERFORMANCE.md](../../../PERFORMANCE.md) for settings, results and hardware limitations.

## Art direction

- **Above the Weather** is the current art direction, on top of Sky Post. The bullets below, and those in `features/` and `ui/`, describe it.
- Sky Post and Above the Weather (both built on `experiment/astra-creative-direction`) are merged into `main` and live. Sky Post’s 3.8-unit island gaps, stepped elevations and short idle orbit supersede the original framing notes in the README.
- One clock lights everything: `useWorldStore.time` (0 dawn → 1 night, opens at golden hour) drives `daylight.ts`, whose palette feeds `Lighting`, `Sky`, `CloudSea` and the mist. Change a colour or sun angle there, never per component. `nightFactor` still says how far the lamps are up. The UI follows through `data-hour` on `<html>`.
- `CloudSea.tsx` is instanced geometry placed in its vertex shader at `SEA_LEVEL` (`skyLayers.ts`); `horizon` in `Sky.tsx` sets where it meets the painted sky; the sea and the sky both read the strokes painted by the `AIR` shader, so the sea fades into the sky. `visiblePatch` draws only the sea the camera can see; keep it covering the whole screen at every window shape. Never move the sky, sun or balloon with the camera: opposing motion made visitors nauseous. Falls end in it, the whale swells it through `seaGuest`. `CloudKoi.tsx` (tier ≥ 2) schools across open sea on cooldowns and defers to `quietSea` in `Whale.tsx` so jumps do not overlap a breach.
