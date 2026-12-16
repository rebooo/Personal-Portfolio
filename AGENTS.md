# Portfolio handoff

This personal portfolio lets visitors explore projects, experience, and milestones by selecting floating voxel islands or browsing a list.

Read this at the start of every task. Before finishing, record every change in [UPDATES.md](UPDATES.md) with one short, dated bullet per change. Update this handoff in the same task whenever a major change affects the architecture, workflow, or outstanding work.

- Add a project or milestone by appending one entry to `src/data/chunks.json`. Use a unique, stable ID and an unused integer grid cell. Terrain, bridges, camera bounds, and list views derive from the data.
- Side Quests opens the personal arcade island. Extend its `sections` in the same JSON file for new records or interests. Detached islands leave neighbouring terrain intact.
- The React/TypeScript app keeps the Three.js world in `src/components/scene/`, the HUD and drawers in `src/components/ui/`, and shared state in `src/state/useWorldStore.ts`. Preserve reduced motion and the Projects fallback for visitors without WebGL.
- Run `npm run dev` locally and `npm run build` to type-check and produce `dist/`. Pushes to `main` deploy to `reboo.win` through GitHub Pages.
- The owner's voxel character (`src/components/scene/features/Resident.tsx`) lives on the chunk with `"avatar": true` builds its own walk grid from the island voxels, and publishes its pose (`residentPose`) so `CameraRig` can follow it while that island is selected.
- Sky Post (the former `experiment/astra-creative-direction` branch) is merged into `main` and live. Its 3.8-unit island gaps, stepped elevations and short idle orbit supersede the original framing notes in the README.
- `MapPins.tsx` projects the buttons from `ControlsHint.tsx` after each tile publishes its offset. New chunks use their title and biome stamp by default. Keep the drawer breakpoints in `src/atlas.css` and `CameraRig.tsx` aligned.
- `Sky.tsx` paints the distant horizon once and shades it on the shared motion clock. `PostBalloon.tsx` links to the first contact entry. `features/Skyworks.tsx` handles the mill and spillway.
- Pending owner input: real portfolio copy, links, and `public/resume.pdf`. See [README.md](README.md) for the chunk schema and biome authoring guide.
