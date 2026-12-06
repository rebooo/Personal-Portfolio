# Voxel Portfolio

A static, interactive 3D portfolio: a floating voxel island made of **chunks**. Each chunk is a project, a job, a skill set or a milestone. Rotate, pan and zoom the isometric map, click a chunk to open its details, or use the Projects / Timeline lists.

Built with React 19, Vite, TypeScript, three.js via React Three Fiber + drei, Tailwind CSS v4, Framer Motion and Zustand. No backend.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # tsc -b
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build locally
```

Requires Node `^20.19` or `>=22.12` (a Vite 8 requirement).

## Add a chunk

**Adding a project or milestone = append one object to [`src/data/chunks.json`](src/data/chunks.json) and push.** No scene, camera or layout code changes: world bounds, camera fit, zoom limits and pan clamps are all computed from the data.

```json
{
  "id": "my-new-project",
  "grid": [2, 0],
  "biome": "workshop",
  "prop": "anvil",
  "title": "My New Project",
  "category": "project",
  "date": "2027-03",
  "summary": "One-sentence lead shown at the top of the drawer.",
  "tags": ["TypeScript", "WebGL"],
  "content": [
    "Bullet point one.",
    "Bullet point two."
  ],
  "links": {
    "github": "https://github.com/your-handle/my-new-project",
    "demo": "https://example.com"
  }
}
```

### Field reference

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique. Also seeds the procedural terrain, so the same id always looks the same. |
| `grid` | `[x, z]` | Integer grid cell. Any integers, including negative. Each cell is one 4×4 chunk; keep cells unique. |
| `biome` | see below | Terrain style. |
| `prop` | see below | Optional small object standing on the chunk. |
| `title` | string | Shown on hover and in the drawer. |
| `category` | `about` `project` `experience` `contact` `milestone` | Colour-coded badge. The Projects list shows `project`, `experience` and `milestone`. |
| `date` | `"YYYY-MM"` or `"YYYY-MM-DD"` | Optional. Powers the Timeline (newest first) and the "Latest" toast (the newest dated chunk). Undated chunks go under "Always here". |
| `summary` | string | Lead paragraph. |
| `tags` | string[] | Chips. |
| `content` | string or string[] | A string is split into paragraphs on blank lines; an array renders as bullet points. |
| `links` | object | Optional: `github`, `demo`, `external`, `resume`, `linkedin`, `email`. `email` becomes a `mailto:` link. `resume` may be relative to `public/` (for example `"resume.pdf"`). |
| `model` | string | Optional `.glb` path (see below). Replaces the procedural visual. |

In development the console warns about duplicate ids, duplicate grid cells and unknown biomes.

### Biomes

| Biome | Look |
| --- | --- |
| `plains` | Grass, leafy trees, a pond, flowers |
| `workshop` | Sandstone terraces and crates |
| `library` | Dense pine forest and a clearing |
| `beacon` | Stone plateau with a glass pillar; a vertical light beam (faint by day, strong at night) with rising motes and a cyan point light |
| `mountain` | Basalt peak with pulsing lava cracks, rising embers and a snow cap |

### Props

`campfire`, `anvil`, `bookshelf`, `lantern`, `trophy`. Campfires and lanterns cast warm light at night.

To add your own biome, add the name to the `Biome` union in `src/types/chunk.ts` and one entry in `BIOME_SPECS` (`src/components/scene/biomes.ts`). Props work the same way via `src/components/scene/props/index.tsx`.

## Swap a chunk for a hand-made `.glb`

1. Put the file in `public/`, for example `public/models/workshop.glb`.
2. Set `"model": "models/workshop.glb"` on the chunk in `chunks.json`.

The model is scaled to fit the 4×4 footprint and rests on the ground; the procedural terrain is used as a placeholder while it loads (and if it fails to load). Hover/click still use the chunk's invisible hit box, so nothing else needs to change.

## Deploy to GitHub Pages

The workflow in `.github/workflows/deploy.yml` builds and deploys on every push to `main`.

1. Push the repo to GitHub.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **Custom domain** (the default): set it in **Settings → Pages**, and put the same domain in [`public/CNAME`](public/CNAME) (currently the placeholder `portfolio.example.com`). Create the DNS record your registrar needs.
4. **Project page** (`https://<user>.github.io/<repo>/`): in the workflow, change `VITE_BASE: '/'` to `VITE_BASE: '/<repo>/'` and delete `public/CNAME`. Locally: `VITE_BASE=/<repo>/ npm run build`.

`VITE_BASE` feeds Vite's `base`, and every asset URL (including `.glb` models and `resume.pdf`) is resolved against it.

## Resume

Drop your PDF at `public/resume.pdf`. The starter data already points `links.resume` of the `library` chunk at `"resume.pdf"`, and the **Resume** tab in the top bar opens the first chunk that has a `links.resume`. If no chunk has one, it opens the first `experience` chunk instead.

## Placeholders to replace

- All copy and links in `src/data/chunks.json` (`you@example.com`, `github.com/your-handle`, …)
- `public/CNAME` and `public/resume.pdf`

## Notes

- **Controls:** left-drag / one finger rotates (azimuth only; the tilt is clamped to ±7° around the iso angle), right-drag / two fingers pans (clamped to the world), scroll / pinch zooms. The map auto-rotates slowly and eases to a stop while you interact, hover a chunk, have a chunk or list open, or the tab is hidden.
- **Idle motion** (island bob, debris tumble, clouds, motes, beam pulse, lava pulse/embers, lamp flicker, trophy hover, auto-rotate) is driven by the module-level `motionScale` / `sceneTime` in `src/components/scene/motion.ts`. Particle systems are GPU-animated (`uTime` uniform + per-point attributes) – never `setState` per frame.
- `prefers-reduced-motion` is respected (live, no reload): no load-in rise, bob, auto-rotate, drift, pulses, embers or flicker; camera moves snap and day/night switches instantly. User-initiated orbit/zoom still works.
- Every chunk adds a few draw calls (one instanced mesh for lit voxels, one for emissive voxels). Campfires, lanterns and beacons each add a point light, so avoid dozens of them.
- If WebGL is unavailable the app skips the canvas and opens the Projects list.
