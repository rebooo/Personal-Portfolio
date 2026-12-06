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
| `grid` | `[x, z]` | Integer grid cell. Any integers, including negative. Each cell is one 6×6 chunk (12×12 voxel columns); keep cells unique. Chunks on orthogonally adjacent cells are joined by a rope bridge automatically. |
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

### Chunks, landings and bridges

A chunk is **12 × 12 voxel columns** (`COLUMNS`, voxel = 0.5 → **6 × 6 world units**) with `CHUNK_GAP = 1.5` between neighbouring footprints. Every chunk gets four flat 2-wide *landing pads* (surface height `LANDING_H`) at the middle of each edge, and for every pair of orthogonally adjacent grid cells that both hold a chunk (`bridgeLinks` in `loadChunks.ts`, derived from the data) one rope-and-plank bridge spans the gap. All bridges share two instanced meshes; each plank is re-placed every frame between the two endpoint chunks' live vertical offsets (`chunkOffsets` in `motion.ts`: load-in rise + bob + hover lift) with a small sag, so the bridges flex as the islands bob out of phase.

Below the surface every island has a tapered, stepped, off-centre rock underside (dirt → stone → dark rock, up to `UNDERSIDE_DEPTH` voxels deep at the tip) with exposed coal / iron / copper / gold on the outer shell, a few magma pockets, and hanging vines (green on grassy biomes) or roots. Tallest allowed column: `SURFACE_MAX` voxels (a dev-mode warning fires if a biome exceeds it); camera framing, clouds, birds, motes and debris are all derived from these constants and the generated chunks.

### Biomes

| Biome | Look |
| --- | --- |
| `plains` | Grass, tall oaks and birches, a sunken pond with shimmering water, flowers, a fence and a signpost; butterflies by day, fireflies by night |
| `workshop` | Sandstone terraces, a stone furnace with a flickering glowing mouth and a smoking brick chimney, workbench, crates, cacti |
| `library` | Mossy cobblestone courtyard, three bookshelves, a lectern with a floating, turning open book, a lantern, pines around; butterflies / fireflies |
| `beacon` | A stepped monument (iron tier → stone tier → glass-bright beacon block) with four lamp pillars; a light beam (faint by day, strong at night) with rising motes and a cyan point light |
| `mountain` | Stacked dark strata, a crater lake of lava, a lava stream that runs down the slope, over the cliff and the underside and ends in a drip; glowing ore on the cliffs, embers |

### Props

`campfire`, `anvil`, `bookshelf`, `lantern`, `trophy`. A prop stands in the flat clearing at the biome's anchor; biomes know about it so nothing doubles up (the library's own bookshelves and lantern step aside for a `bookshelf` / `lantern` prop; a campfire gets its own smoke). A prop is just data: static boxes merged into the chunk's decor mesh (`propBoxes`) plus typed features for its animated parts (`propFeatures`), both in `src/components/scene/props/index.ts`.

### Features

Biomes emit a typed list of **features**; small components render them (`src/components/scene/features/`), so any future biome can reuse them:

| Feature | What it is |
| --- | --- |
| `smoke` | Slow rising pixel smoke puffs (campfire, chimney) |
| `beam` | Beacon light beam, motes and point light |
| `floatingBook` | Open book bobbing and turning above a lectern, with sparkles |
| `furnaceGlow` | Flickering emissive furnace mouth + warm point light (scaled by night) |
| `lantern`, `campfire`, `anvilGlow`, `trophy` | Animated parts of the props |
| `critters` | Butterflies over flower patches by day, fireflies above the treetops at night |

### Add a biome

1. Add the name to the `Biome` union in `src/types/chunk.ts`.
2. Add one `BiomeSpec` (`src/components/scene/biomes/<name>.ts`: heights, top/body colours, `decorate`) and register it in `BIOME_SPECS` (`biomes/index.ts`). `decorate` gets a context with the voxel grid, the column height map, `box()` for small decorations, `reserve()` for cells to keep free and `features`.

### Add a feature

1. Add a member to the `Feature` union in `src/components/scene/voxel.ts` (e.g. `{ kind: 'windmill'; pos: Vec3 }`).
2. Write its component in `src/components/scene/features/` – animate with `sceneTime` / `sceneDt` / `motionScale` from `motion.ts` (so reduced motion freezes it), `nightFactor` for night effects, mutate refs / uniforms in `useFrame`, never `setState`.
3. Add a `case` for it in `features/index.tsx`, then push `{ kind: 'windmill', pos }` from any biome's `decorate` (or from a prop in `props/index.ts`).

## Swap a chunk for a hand-made `.glb`

1. Put the file in `public/`, for example `public/models/workshop.glb`.
2. Set `"model": "models/workshop.glb"` on the chunk in `chunks.json`.

The model is scaled to fit the 6×6 footprint and rests on the ground; the procedural terrain is used as a placeholder while it loads (and if it fails to load). Hover/click still use the chunk's invisible hit box, so nothing else needs to change.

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
- **Idle motion** (island bob, bridge flex, debris tumble, two cloud bands, birds, butterflies / fireflies, smoke, vine sway, water shimmer, floating book, motes, beam pulse, lava pulse/embers, lamp flicker, trophy hover, auto-rotate) is driven by the module-level `motionScale` / `sceneTime` in `src/components/scene/motion.ts`. Particle systems are GPU-animated (`uTime` uniform + per-point attributes) – never `setState` per frame.
- `prefers-reduced-motion` is respected (live, no reload): no load-in rise, bob, auto-rotate, drift, pulses, embers, flicker, birds, butterflies, smoke, vine sway or water shimmer (everything stays visible, just still); camera moves snap and day/night switches instantly. User-initiated orbit/zoom still works.
- Rendering budget: grid voxels are **face-culled** into ONE opaque, ONE emissive and ONE water geometry per chunk (per-vertex colour + ambient occlusion); props, flowers and other sub-voxel details are merged into ONE more. The default five-chunk world renders in ≈ 60 draw calls and ≈ 30k triangles including the shadow pass. Campfires, lanterns, the furnace and beacons each add a point light, so avoid dozens of them.
- If WebGL is unavailable the app skips the canvas and opens the Projects list.
