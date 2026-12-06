# Project updates

## 2026-12-06

- Fixed flickering stepping-stone tops by stacking the stone body under its grass or stone cap with no overlap.
- Fixed path routing so winding paths reach solid prop clearings again; About Me, The Beacon and Summit regain their landing paths, and About Me its path lanterns.
- Kept the plains pond shore off clearings, the cottage, and landing forecourts, shrinking the pond on crowded islands.
- Added a small voxel character of the owner on About Me that warms up at the campfire, strolls to landings and lookouts, looks around and waves.
- Added the optional `avatar` chunk field and exposed the final terrain heightmap on generated chunk data.
- Shortened the header subtitle from Voxel portfolio to Portfolio.
- Sped up cloud drift by about 40% in all three layers.
- Restored slow ambient cloud drift in all three layers with per-cloud speeds, meander, and invisible wrap-around recycling.
- Renamed Beyond Work to Side Quests in navigation, chunk title, and docs.
- Updated Side Quests Valorant record titles to PlayVS National Champion and 2x IHSEA Valorant State Champion.
- Set no-cache meta on `index.html` so reboo.win picks up new hashed bundles after deploys instead of a stale shell.
- Added an original voxel wordmark, compact navigation, and solid map panels with locally hosted Bungee, Space Grotesk, and DM Sans.
- Added the detached Side Quests arcade island and a data-driven Valorant record accessible from the map or navigation.
- Refined lava into slower gold and red-orange channels that soften at a distance.
- Fixed all three cloud layers at their seeded positions and gave them crisp, shaded voxel faces.
- Added red-orange and gold lava pixels, slow downward flow, and a soft crater glow.
- Added a one-sentence project overview to the agent handoff.
- Added the agent handoff and change log.
- `9c060ac` Gave islands irregular footprints, varied elevations, angled bridges, stepping stones, and more biome detail. Added a cloud sea that fades in with zoom and translucent clouds over islands.
- `06eaeb5` Expanded islands with tapered undersides, rope bridges, richer biomes, layered clouds, birds, and insects. Added face culling and centered the HUD.
- `1c60319` Configured GitHub Pages to serve reboo.win.
- `a16106b` Added island bobbing, camera auto-rotation, drifting clouds and debris, beacon light, and animated props with reduced-motion support.

## 2026-12-05

- `5b0c5ed` Created the data-driven voxel portfolio with five biomes, map navigation, detail drawers, list views, day/night lighting, milestone toast, and GitHub Pages deployment.
