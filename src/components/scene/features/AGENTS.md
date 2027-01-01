# Characters and animated details

Biomes and props emit typed `Feature` records (`../voxel.ts`); `index.tsx` maps each kind to a component here. To add one, follow README “Add a feature”. Rendering rules, including batching and lamps, are in the [scene AGENTS.md](../AGENTS.md).

- The owner's voxel character (`src/components/scene/features/Resident.tsx`) lives on the chunk with `"avatar": true`, builds its own walk grid from the island voxels, and publishes its pose (`residentPose`) so `CameraRig` can follow it while that island is selected.
- Residents: `Runner.tsx` (post round over every bridge, planned from the data), `features/Keepers.tsx` (one per island), `features/Resident.tsx` (the owner). `features/walk.ts` holds the shared walk grid.
- Ambient crowned bees (`features/CrownBee.tsx`) visit butterfly patches on tiers ≥ 3 (spawn garden only on mobile). `features/beeFlight.ts` precomputes a clearance-safe loop from chunk columns, decor boxes and grass sway; runtime only samples it. Verify with `node scripts/check-bee.mjs`.
- Boo, the ghost: each biome pushes one `{ kind: 'boo' }` feature (there is a fallback spot); `BooLayer.tsx` owns the buttons, lines, hints and log. Found ghosts are kept in `localStorage` under `reboo:found`.
- `PostBalloon.tsx` links to the first contact entry. `features/Skyworks.tsx` handles the mill and spillway.
