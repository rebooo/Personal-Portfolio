# Voxel Portfolio

A static, interactive 3D portfolio: floating voxel islands above a sea of clouds, made of **chunks**. Each chunk is a project, a job, a skill set or a milestone. Rotate, pan and zoom the isometric map, click a chunk to open its details, or use the Projects / Timeline lists.

Built with React 19, Vite, TypeScript, three.js via React Three Fiber + drei, Tailwind CSS v4, Framer Motion and Zustand. No backend.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # tsc -b
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build locally
npm run profile    # instrumented Chrome benchmark (needs a local Chrome install; see PERFORMANCE.md)
```

Requires Node `^20.19` or `>=22.12` (a Vite 8 requirement).

Pushes to `main` deploy the production build to [reboo.win](https://reboo.win) via GitHub Pages.

### Loading screen

Before React mounts, `index.html` paints a sunset ascent: the **RE:SKY** pixel title, a striped hot-air balloon with a visitor and pet penguin in the basket, layered clouds and a milestone-driven progress bar. Styles and inlined SVG artwork live in [`src/arrival/`](src/arrival/); milestones and exit timing are in [`src/components/ui/arrival.ts`](src/components/ui/arrival.ts). A ready map triggers a cloud-canopy wipe into the islands; reduced motion skips the ride and shows confirmed progress only. See [src/arrival/AGENTS.md](src/arrival/AGENTS.md) for animation names, cleanup rules and fallback behaviour.

### Performance

The scene picks one of five quality tiers from hardware hints. Every device with a GPU keeps the painted terrain, sun shadows, antialiasing and lamplight; tiers differ mostly in resolution and shadow detail, and sustained load lowers the resolution further until it passes. The idle map keeps at least 60 FPS where the display can. Islands are built one at a time and shaders are compiled behind the loading screen. For measurements, profiler usage and the limits of emulated devices, see [PERFORMANCE.md](PERFORMANCE.md). Scene contributors should read `quality.tsx`, `mesher.ts` and the performance rules in [the scene AGENTS.md](src/components/scene/AGENTS.md).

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
| `grid` | `[x, z]` | Integer grid cell. Any integers, including negative. Each cell holds one chunk of up to 7×7 world units (14×14 voxel columns; the island itself is an organic shape inside that box); keep cells unique. Chunks on orthogonally adjacent cells are joined by a rope bridge or floating stepping stones automatically. |
| `detached` | boolean | Optional. Keeps an island separate from neighbouring bridge landings. |
| `avatar` | boolean | Optional. Places the owner's voxel character on this island; it strolls between the prop, the bridge landings and lookout spots near the rim. Use on one chunk. |
| `biome` | see below | Terrain style. |
| `prop` | see below | Optional small object standing on the chunk. |
| `elevation` | number | Optional island height above the base plane, in world units (may be negative). Default per biome (beacon +1.9, mountain +1.5, plains +0.95, workshop −0.35, library −0.5, arcade −1.25) plus a small hashed jitter (±0.2); an explicit value is used as given. |
| `title` | string | Shown on hover and in the drawer. |
| `category` | `about` `project` `experience` `contact` `milestone` `personal` | Side Quests opens the first personal island. The Projects list shows `project`, `experience` and `milestone`. |
| `date` | `"YYYY-MM"` or `"YYYY-MM-DD"` | Optional. Powers the Timeline (newest first) and the "Latest" toast (the newest dated chunk). Undated chunks go under "Always here". |
| `summary` | string | Lead paragraph. |
| `tags` | string[] | Chips. |
| `content` | string or string[] | A string is split into paragraphs on blank lines; an array renders as bullet points. |
| `sections` | { title, entries: string[] }[] | Optional titled lists below the write-up. Append achievements or future topics to the Side Quests entry here. |
| `links` | object | Optional: `github`, `demo`, `external`, `resume`, `linkedin`, `email`. `email` becomes a `mailto:` link. `resume` may be relative to `public/` (for example `"resume.pdf"`). |
| `model` | string | Optional `.glb` path (see below). Replaces the procedural visual. |

In development the console warns about duplicate ids, duplicate grid cells and unknown biomes.

### Chunks, shape masks, elevation and links

A chunk is a **14 × 14 voxel box** (`COLUMNS`, voxel = 0.5 → **7 × 7 world units**) placed on a grid with `CHUNK_GAP = 2` between neighbouring boxes (`CHUNK_PITCH` = 9). It is *not* a square slab:

- **Shape mask** (`biomes/shape.ts`). Every island gets a deterministic organic footprint seeded from its id + biome: a noise-perturbed superellipse whose radius per angle is `base × (0.7 … 1.0)` plus 2–3 octaves of angular noise, a random centre offset (±1 column), jutting lobes, bites and carved corners, and per-biome character (`ShapeStyle`: rounder plains, jagged mountains, a rectangular terrace on the workshop …). The mask is smoothed (no 1-cell spikes or pinholes), kept connected (flood fill, largest component) and always contains the landing pads of its links (a short peninsula is grown towards a landing if the rim is too far away). Adding a neighbour later reshapes that edge, which is fine.
- **Cliffs.** The surface height falls off towards the rim in 1–2 voxel ledges along some stretches (noise-selected) and stays sheer along others. The rocky underside (dirt → stone → dark rock, up to `UNDERSIDE_DEPTH` voxels) follows the distance to the rim plus an off-centre tip and two secondary spikes, with exposed ore, magma pockets and hanging vines / roots on the shell. Overhangs (ledges past the rim with open air below) are just voxels – the face-culling mesher needs no special case.
- **Elevation + jitter** (`chunkOrigin` in `loadChunks.ts`). Each chunk's origin is `grid × pitch` plus a hashed xz jitter of up to ±0.35 and its elevation (see the field table), so the grid never reads as a lattice. `src/components/scene/layout.ts` exports `chunkLayout(chunk)` (world origin, elevation, tight xz bounds of everything solid, convex hull, top / bottom y) and `sceneExtents()`; hit boxes, outlines, tooltips, focus framing, camera fit and Y range, pan clamps, shadow bounds, cloud altitudes and bird altitude all use it.
- **Landings and links** (`bridgeLinks` in `loadChunks.ts`, derived from the data). Every pair of orthogonally adjacent cells that both hold a chunk gets one link. The landing position along the shared edge is picked from the sorted pair key – independently on each side, off-centre – so links are angled in plan. A chunk carves a landing (flat 2-wide pad at `LANDING_H`, a clear forecourt and a winding path 1 voxel lower than its surroundings that leads to the prop clearing) **only on sides that have a neighbour**. A link is a *rope bridge* (planks along the 3D segment between the two landings, catenary sag, rope posts and rails) or, when the elevation difference is above ~1 world unit or the pair hash says so (~1 in 3), 4–6 floating *stepping stones* (stone / grass-topped blocks arcing between the landings, each with its own bob). All links share **three** instanced meshes and follow both chunks' live offsets every frame (`chunkOffsets` in `motion.ts`: load-in rise + bob + hover lift).

### Biomes

Every biome builds multi-tier terrain (1–3 hills / plateaus, ledges, a recessed winding path from each landing to the prop clearing) and dense sub-voxel detail that sits flush on the height map.

| Biome | Look |
| --- | --- |
| `plains` | Cozy plank cottage on a plot one block above the clearing (log corners, stepped roof, door, warm emissive windows, chimney smoke), cobble / dirt path, round / tall / bushy / birch trees, bushes, mushrooms, flower patches, a sunken pond with a short fence, hanging lanterns, campfire clearing; butterflies by day, fireflies by night |
| `workshop` | Open-air timber shelter (4 posts, sloped plank roof) over a furnace with a glowing mouth, chimney, smoke and drifting embers and the anvil; stacked barrels (iron bands) and crates, workbench, a minecart track ending in a cart with an ore pile, sandstone terraces, cacti |
| `library` | Terraced stone garden (retaining walls, planters), ruined archway and mossy pillars of broken heights, bookshelves with book piles, glowing rune plates / stones (slow pulse), lanterns, lectern with a floating, turning open book, pines; butterflies / fireflies |
| `beacon` | A banded, eight-sided lighthouse with a railed gallery and a turning lamp, inside a broken, mossy ring wall; stone braziers; cyan crystal clusters on the rock, the cliff sides and the underside; a pillar box, parcels and the pelican postmaster |
| `arcade` | A wooden arcade cabinet on a small grassy stage, with a pixel crown and tournament pennants |
| `mountain` | Jagged, asymmetric basalt spires with strata and pale caps, a lava pool and a lava stream that runs over the cliff and the underside, glowing magma cracks down the cliff faces, dark-stone overhangs |

### Props

`campfire`, `anvil`, `bookshelf`, `lantern`, `trophy`. A prop stands in the flat clearing at the biome's anchor; biomes know about it so nothing doubles up (the library's own bookshelves and lantern step aside for a `bookshelf` / `lantern` prop; a campfire gets its own smoke). A prop is just data: static boxes merged into the chunk's decor mesh (`propBoxes`) plus typed features for its animated parts (`propFeatures`), both in `src/components/scene/props/index.ts`.

### Features

Biomes emit a typed list of **features**; small components render them (`src/components/scene/features/`), so any future biome can reuse them:

| Feature | What it is |
| --- | --- |
| `smoke` | Slow rising pixel smoke puffs (campfire, chimney) |
| `lamp` | Lighthouse lamp: two turning beams, a flare when they face the visitor, and a warm point light |
| `keeper` | A resident with one small job: `smith`, `owl`, `pelican`, `goat`, `cat`, `ducks`, `player` |
| `boo` | The island's hidden ghost: `pos` (tucked away), `peek` (offset when it looks out) |
| `screen`, `pennant` | The running arcade game; the streaming summit flag |
| `floatingBook` | Open book bobbing and turning above a lectern, with sparkles |
| `furnaceGlow` | Flickering emissive furnace mouth + warm point light (scaled by night) |
| `lantern`, `campfire`, `anvilGlow`, `trophy` | Animated parts of the props |
| `critters` | Butterflies over flower patches by day, fireflies above the treetops at night |
| `glows` | Soft additive glow sprites (lanterns, windows, braziers, rune plates, crystals): ONE `Points` per chunk, flicker / pulse, no real lights |
| `flames` | Flickering emissive flame cubes for braziers (ONE instanced mesh) |
| `embers` | Sparse warm embers drifting up from a list of sources (the forge chimney); reuses `LavaEmbers` |

### Add a biome

1. Add the name to the `Biome` union in `src/types/chunk.ts` (and a default elevation in `loadChunks.ts`).
2. Add one `BiomeSpec` (`src/components/scene/biomes/<name>.ts`) and register it in `BIOME_SPECS` (`biomes/index.ts`): a `ShapeStyle` for the footprint mask, base `height`, `top` / `body` colours, a `plan(c)` hook that claims structures and the prop clearing (`c.claim(w, d, …)` finds, flattens and reserves a free rectangle inside the mask, and `clear` keeps a surrounding ring free for claims that build outside their rectangle; call `c.setAnchor`), an optional `relief(c)` hook (hills, terraces: `c.hill`) and `decorate(c)` for trees, structures and features. The generator then routes the paths (`c.route`), applies the cliff ledges, paints the terrain and builds the underside. `Ctx` also offers `box` (static sub-voxel box), `lit` (emissive box), `glow` (glow sprite), `scatter` / `freeCells` (free columns), `put` (voxel) and `features`. `biomes/decor.ts` has ready-made bushes, mushrooms, barrels, crates, lantern posts, planters, rune plates, crystals and braziers.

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
3. **Custom domain** (the default): set it in **Settings → Pages**, and put the same domain in [`public/CNAME`](public/CNAME) (this site uses `reboo.win`). Create the DNS record your registrar needs.
4. **Project page** (`https://<user>.github.io/<repo>/`): in the workflow, change `VITE_BASE: '/'` to `VITE_BASE: '/<repo>/'` and delete `public/CNAME`. Locally: `VITE_BASE=/<repo>/ npm run build`.

`VITE_BASE` feeds Vite's `base`, and every asset URL (including `.glb` models and `resume.pdf`) is resolved against it.

## Resume

Drop your PDF at `public/resume.pdf`. The starter data already points `links.resume` of the `library` chunk at `"resume.pdf"`, and the **Resume** tab in the top bar opens the first chunk that has a `links.resume`. If no chunk has one, it opens the first `experience` chunk instead.

## Placeholders to replace

- All copy and links in `src/data/chunks.json` (`you@example.com`, `github.com/your-handle`, …)
- `public/resume.pdf` (and `public/CNAME` if you deploy a fork to your own domain)

## Notes

- **Cloud clearance and water motion.** The mean cloud height is `SEA_LEVEL` in `skyLayers.ts` (−6.35 world units). Lowering that shared level leaves more of the island silhouettes visible and keeps waterfall lengths and mist positions aligned with the sea. The Library spillway uses a shader for accelerating foam streaks and reuses its existing droplet geometry for splashes. The spillway and pond ripples use the shared scene clock, which freezes under reduced motion.

- **Controls:** left-drag / one finger rotates (azimuth only; the tilt is clamped to ±7° around the iso angle), right-drag / two fingers pans (clamped to the world, wider when zoomed out), scroll / pinch zooms (down to 0.55× the fit zoom). Wheel and button zoom ease to their target, trackpad scrolling zooms by its distance, drag momentum is the same at every refresh rate, and island glides ease in and out. The sun dial in the header sets the time of day. The map auto-rotates slowly and eases to a stop while you interact, hover a chunk, have a chunk or list open, or the tab is hidden.
- **Resident** (`features/Resident.tsx`): the owner's small voxel character lives on the chunk flagged `avatar`. It warms its hands at the campfire, strolls to a bridge landing or a lookout near the rim, looks around (sometimes waves) and strolls back. Its walk grid is derived once from the island's voxels and decorations (8-neighbour shortest paths, one-voxel steps, a body-radius clearance), so it never walks through trees, fences, seats or the fire. It stands still under reduced motion. Selecting its island switches `CameraRig` into follow mode: a critically damped spring tracks his live pose (published as `residentPose` in `motion.ts`, without the island bob), leads slightly while he walks, keeps him centred in the area beside the drawer, and hides the selection outline. The character also publishes his next few route points. When cover hides most of him (or the way just ahead), the camera makes a small adjustment (at most ~36° of orbit or a slight tilt, never beyond 60° of its home angle: where following began or where the visitor last left it) along a smooth S-curve; a hidden foot or shoulder is left to the see-through outline, and once the home angle shows him well again it drifts back. `occlusion.ts` ray-marches the islands' voxel grids and larger decorations for that test, and the camera leaves the view alone while the visitor is orbiting or zooming (and for 1 s after). While the island is selected, any part of him behind cover shows through as a crisp white outline, like Minecraft's glowing effect: his body boxes mark the stencil, then the same boxes grown by about 1.6 px are drawn only outside that mask and only where the world's depth is in front of them (the canvas enables `stencil` for this). Closing the drawer or picking another island glides back to the normal framing; under reduced motion the camera simply holds on him.
- **Time of day** (`daylight.ts`): `time` runs 0 → 1 through dawn, midday, golden hour, sunset and night. Each key sets the light's bearing, height and colour, the sky and bounce fill, four sky inks and three cloud inks, and how far the lamps are up. Everything interpolates between keys, so the dial can be scrubbed. The painted sun matches the shadows in the opening view and stays put when the view turns, because a still sky keeps turning comfortable.
- **Cloud sea** (`CloudSea.tsx`): one instanced field of blocks. `visiblePatch` works out each frame exactly which part of the sea the camera can see (any window, zoom, tilt, bearing or pan, plus a margin) and draws only those blocks. Heights come from a baked, tileable field of overlapping domes, worked out once per block in a small texture pass; tops are lit by the slope of the billow they belong to, billows shade each other, and the islands' real shadow map falls on them. Only the three faces a camera above can see are drawn. Near the horizon each pixel fades into the same painted `AIR` strokes as the sky, so turning never makes a cloud shrink or pop.
- **Runner** (`Runner.tsx`): plans one closed tour over `bridgeLinks`, visiting each connected island's clearing once. If any leg is not walkable, the runner simply stays home. New chunks join the round automatically.
- **Boo**: one ghost per island, found by clicking (or focusing) it while it peeks out. Finding all of them releases sky lanterns, which return every night. Under reduced motion the ghosts stay visible and still.
- **Lava**: the existing emissive mesh shades square pixels from red-orange to gold. The pattern flows slowly down cliff faces using the reduced-motion-aware scene clock, with a soft glow at the crater.
- **Idle motion** (island bob, bridge / stepping-stone flex, debris tumble, birds, butterflies / fireflies, crowned bees, cloud koi, smoke, vine sway, water shimmer, floating book, lighthouse lamp, runner, keepers, ghosts, whale, petals, grass, lava pulse/embers, lamp flicker, trophy hover, auto-rotate) is driven by the module-level `motionScale` / `sceneTime` in `src/components/scene/motion.ts`. Particle systems are GPU-animated (`uTime` uniform + per-point attributes) – never `setState` per frame. Crowned bees plan obstacle-aware loops once per island (`beeFlight.ts`); cloud koi choose a camera-visible sea lane clear of islands and pause around whale breaches.
- `prefers-reduced-motion` is respected (live, no reload): no arrival, bob, auto-rotate, drift, pulses, embers, flicker, birds, butterflies, smoke, vine sway or water shimmer (everything stays visible, just still); camera moves snap and the time of day switches instantly. User-initiated orbit/zoom still works.
- **Rendering budget:** grid voxels are **face-culled** into ONE opaque, ONE emissive and ONE water geometry per chunk (per-vertex colour + ambient occlusion); props, flowers and other sub-voxel details are merged into ONE more on the `high` tier. Every other tier folds all of these except water into a single mesh per island. `quality.tsx` picks the tier (resolution, shadows, cloud detail). Animated figures batch through `FigureBatches.tsx`. Only the campfire, the standing lantern(s), the furnace and the beacon add real point lights (≤ 6 in the whole scene, `high` tier only; the others bake the same light in `lamps.ts`); extra lanterns, windows, braziers, rune plates and crystals are emissive voxels / boxes plus a cheap additive glow sprite, never lights – keep it that way. Measured draw calls and frame times: [PERFORMANCE.md](PERFORMANCE.md).
- If WebGL is unavailable the app skips the canvas and opens the Projects list.
