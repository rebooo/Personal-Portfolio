# Portfolio handoff

This personal portfolio lets visitors explore projects, experience, and milestones by selecting floating voxel islands or browsing a list.

Read this at the start of every task, then open only what the table below names for the job. Before finishing, record every change in [UPDATES.md](UPDATES.md) with one short, dated bullet per change (newest date first; read only the top of that file). When a major change affects the architecture, workflow, or outstanding work, update the handoff that covers it in the same task: this file, or the `AGENTS.md` in the folder concerned.

## Where to go

Each folder's `AGENTS.md` holds the rules for that folder. Read it before editing there. A job that spans rows needs each row's file.

| Job | Read first | Work in |
| --- | --- | --- |
| Add or edit a project, job, milestone or link | README “Add a chunk” | `src/data/chunks.json` |
| Loading screen, first paint, fallback to Projects | [src/arrival/AGENTS.md](src/arrival/AGENTS.md) | `src/arrival/`, `index.html`, `src/components/ui/arrival.ts` |
| Header, drawer, lists, pins, buttons, styling | [src/components/ui/AGENTS.md](src/components/ui/AGENTS.md) | `src/components/ui/`, `src/atlas.css` |
| Camera, light, sky, sea, rendering, frame rate | [src/components/scene/AGENTS.md](src/components/scene/AGENTS.md) | `src/components/scene/` |
| Characters, wildlife, ghosts, animated props | [scene/features/AGENTS.md](src/components/scene/features/AGENTS.md), then the scene file | `src/components/scene/features/` |
| Island terrain or a new biome | README “Chunks, shape masks, elevation and links” to “Add a biome” | `src/components/scene/biomes/` |
| Measure performance | [PERFORMANCE.md](PERFORMANCE.md) | `scripts/profile.mjs` |
| Deploy, domain, resume file | README “Deploy to GitHub Pages” and “Resume” | `.github/workflows/`, `public/` |

README is long: search for the heading instead of reading it all. Its “Notes” section explains how each scene system behaves. Skip `dist/`, `node_modules/` and `package-lock.json`.

## Rules for every task

- Add a project or milestone by appending one entry to `src/data/chunks.json`. Use a unique, stable ID and an unused integer grid cell. Terrain, bridges, camera bounds, and list views derive from the data.
- Side Quests opens the personal arcade island. Extend its `sections` in the same JSON file for new records or interests. Detached islands leave neighbouring terrain intact.
- The React/TypeScript app keeps the Three.js world in `src/components/scene/`, the HUD and drawers in `src/components/ui/`, and shared state in `src/state/useWorldStore.ts`. Preserve reduced motion and the Projects fallback for visitors without WebGL.
- Run `npm run dev` locally and `npm run build` to type-check and produce `dist/`. Pushes to `main` deploy to `reboo.win` through GitHub Pages.
- Pending owner input: real portfolio copy, links, and `public/resume.pdf`. See [README.md](README.md) for the chunk schema and biome authoring guide.

For detailed written work such as reports, reviews and audits (not the UPDATES.md bullets): Do not set yourself a word, page or item target. Keep each point tight, but never shorten the work by leaving points out: the reader uses it as the full record and will not re-read the sources, so anything omitted is lost to them. Keep any summary short and let the body run as long as the material needs.
