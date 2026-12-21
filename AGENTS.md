# Portfolio handoff

This personal portfolio lets visitors explore projects, experience, and milestones by selecting floating voxel islands or browsing a list.

Read this at the start of every task. Before finishing, record every change in [UPDATES.md](UPDATES.md) with one short, dated bullet per change. Update this handoff in the same task whenever a major change affects the architecture, workflow, or outstanding work.

- Add a project or milestone by appending one entry to `src/data/chunks.json`. Use a unique, stable ID and an unused integer grid cell. Terrain, bridges, camera bounds, and list views derive from the data.
- Side Quests opens the personal arcade island. Extend its `sections` in the same JSON file for new records or interests. Detached islands leave neighbouring terrain intact.
- The React/TypeScript app keeps the Three.js world in `src/components/scene/`, the HUD and drawers in `src/components/ui/`, and shared state in `src/state/useWorldStore.ts`. Preserve reduced motion and the Projects fallback for visitors without WebGL.
- Run `npm run dev` locally and `npm run build` to type-check and produce `dist/`. Pushes to `main` deploy to `reboo.win` through GitHub Pages.
- `quality.tsx` owns the five render tiers and manually advances Fiber in seconds. Store changes and input wake the scene. Async visuals that finish loading while asleep should dispatch `map-loaded`. The DOM stays at native resolution.
- `FigureBatches.tsx` collects `PieceMesh` poses after world matrices update. Use `Part` for new articulated figures and keep custom unbatched shaders separate.
- Run `npm run profile` with local Chrome for instrumented production measurements. See [PERFORMANCE.md](PERFORMANCE.md) for settings, results and hardware limitations.
- The owner's voxel character (`src/components/scene/features/Resident.tsx`) lives on the chunk with `"avatar": true`, builds its own walk grid from the island voxels, and publishes its pose (`residentPose`) so `CameraRig` can follow it while that island is selected.
- Sky Post and Above the Weather (both built on `experiment/astra-creative-direction`) are merged into `main` and live. Sky Post’s 3.8-unit island gaps, stepped elevations and short idle orbit supersede the original framing notes in the README.
- `MapPins.tsx` projects the buttons from `ControlsHint.tsx` after each tile publishes its offset. New chunks use their title and biome stamp by default. Keep the drawer breakpoints in `src/atlas.css` and `CameraRig.tsx` aligned.
- **Above the Weather** is the current art direction, on top of Sky Post. The next bullets describe it.
- One clock lights everything: `useWorldStore.time` (0 dawn → 1 night, opens at golden hour) drives `daylight.ts`, whose palette feeds `Lighting`, `Sky`, `CloudSea` and the mist. Change a colour or sun angle there, never per component. `nightFactor` still says how far the lamps are up. The UI follows through `data-hour` on `<html>`.
- `CloudSea.tsx` is instanced geometry placed in its vertex shader at `SEA_LEVEL` (`skyLayers.ts`); `horizon` in `Sky.tsx` sets where it meets the painted sky; both share the `AIR` shader so the sea fades into it. `visiblePatch` draws only the sea the camera can see; keep it covering the whole screen at every window shape. Never move the sky, sun or balloon with the camera: opposing motion made visitors nauseous. Falls end in it, the whale swells it through `seaGuest`.
- Residents: `Runner.tsx` (post round over every bridge, planned from the data), `features/Keepers.tsx` (one per island), `features/Resident.tsx` (the owner). `features/walk.ts` holds the shared walk grid.
- Boo, the ghost: each biome pushes one `{ kind: 'boo' }` feature (there is a fallback spot); `BooLayer.tsx` owns the buttons, lines, hints and log. Found ghosts are kept in `localStorage` under `reboo:found`.
- UI materials in `src/atlas.css`: `board` (controls, hour-tinted, pixel-cut corners) and `letter` (anything to read, airmail paper with `Postage`).
- `PostBalloon.tsx` links to the first contact entry. `features/Skyworks.tsx` handles the mill and spillway.
- Pending owner input: real portfolio copy, links, and `public/resume.pdf`. See [README.md](README.md) for the chunk schema and biome authoring guide.
