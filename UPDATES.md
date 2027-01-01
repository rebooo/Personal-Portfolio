# Project updates

## 2026-12-31

- Turned the root AGENTS.md into a short job-to-folder router.
- Moved the loading screen, UI, scene and character rules into an AGENTS.md in each folder, and added a file map for the scene.
- Pointed the README's handoff links at the new files.

## 2026-12-29

- Documented the eased camera controls, idle frame rate and sliced startup in README.
- Turned the camera smoothly through Reset; it used to slide sideways and snap about 30° at the end.
- Kept map pins and Boo's button locked to their islands while the map turns, placed to the device pixel.
- Eased pins apart when they crowd each other, with some slack so they no longer flicker between positions.
- Eased the zoom buttons and mouse wheel, and scaled trackpad scrolling by its distance.
- Made drag momentum the same at every refresh rate.
- Eased island glides in as well as out.
- Returned orbit and zoom about two seconds into About Me, even while the character is walking.
- Kept the idle map at 60 FPS or more on every device instead of dropping to 30 after 20 seconds, and stopped 100 Hz screens from running at 50.
- Timed the display behind the loading screen, so the picture no longer freezes before most resolution changes.
- Raised resolution again only while the view is still.
- Built the islands one at a time and compiled every shader behind the loading screen, which removed the longest startup freezes.
- Started downloading the map code before the page shell renders.
- Stopped the whole 3D scene from re-rendering on hover, selection, hour changes and the reveal.
- Prepared the first letter and its fonts while idle, so the first drawer opens with less of a stall.
- Replaced the browser date formatter with a month table, removing the stall when the news toast appears.
- Moved the sun dial's orb by transform and eased it on taps and keys.
- Repainted the sky every frame while a meteor crosses, and updated bridges every frame while islands move.
- Smoothed the courier's steps on and off bridges, Boo's spring at low frame rates and the birds' banking.
- Made the profiler turn the camera exactly, so builds with different drag damping show the same view.

## 2026-12-25

- Added crowned bees that dip over flower patches during daylight and settle with reduced motion.
- Added occasional cloud koi with staggered leaps, a rare golden leader and quiet intervals around whale breaches.
- Scaled the new wildlife by render tier and hid it when the renderer is strained.
- Routed crowned bees around island geometry with smooth climbs and clearance for the full wing sweep.
- Added `npm run check-bee` to check both gardens over the complete flight cycle, including reduced motion.
- Documented crowned bees, cloud koi, and `beeFlight` clearance in AGENTS.md and README.

## 2026-12-22

- Documented the RE:SKY cinematic arrival in README and named the loader SVGs in the handoff.
- Drew a smiling visitor in a leather aviator cap, blue goggles and windblown scarf in the loading balloon’s basket, with a small pet penguin peeking over the rim beside them.
- Changed the loading screen title from Sky Post to RE:SKY in the same pixel lettering, along with its accessible label and reload link.
- Cleared both letters from the loading balloon, leaving a clean striped canopy.
- Replaced the loading balloon’s aviator with a penguin.
- Added an original blocky bee on the loading balloon’s brass cap.
- Gave the loading bar a calmer pace when the app starts before the first paint, removing its opening leap on cold desktop loads.
- Matched the loading bar's speed from stage to stage, removing the 13-point jump on slow phones when the map code arrives.
- Raised the balloon and sign together, with the balloon growing from its basket so the pilot never starts behind the title.
- Drew the first loading caption as an inlined SVG so its plate never paints empty or changes width.
- Held stage names for a longer sustained wait and skipped ones delayed by the work they describe, so none flash just before the map opens.
- Set the loading balloon beside its title, bar and caption on short landscape phones, sized to the visible height so browser bars and notches never hide the reload link.
- Redrew the loading screen as a sunset ascent with a mail balloon, Sky Post lettering, a distant outpost and layered voxel clouds in inlined SVGs.
- Added a climbing, swaying balloon with a flickering burner while clouds sink past at different depths and streaks of air rush down.
- Replaced the loader fade with cloud banks that sweep over the screen and part to reveal the ready map as the balloon shrinks away.
- Rebuilt the progress bar as a brass rail with a moving glint and a glide that starts quickly and slows before the next milestone.
- Limited loading stage names to sustained waits and crossfaded between them.
- Gave the Projects fallback a short plain fade without filling the bar or playing the map reveal.
- Kept the new loader still under reduced motion, with confirmed progress only, no streaks or cloud reveal and immediate removal.
- Made the loader inert on exit and removed it when its last animation ends or is cancelled, with a backup timer.
- Moved the loader styles and artwork into `src/arrival/` and updated the handoff with its readiness and animation name rules.
- Restyled the loading screen with an 18-cell experience bar, a floating voxel envelope, pixel lettering and blocky sunset clouds that sink as the visitor climbs.
- Made loading progress glide between real milestones with compositor transitions and removed the four in-frame warm-up steps that made it hop.
- Cleared the loading sign before the sky fades so the cloud banks dissolve into the real cloud sea without text over the islands.
- Added short loading stage names after 1.2 seconds and moved the reload link into the same row to avoid layout shifts.
- Kept the loader still and on exact milestones under reduced motion, and rechecked failed, stalled and late downloads in Chrome.
- Moved the loading screen into the initial HTML and inlined the stylesheet through Vite for first paint.
- Added a pixel envelope and an accessible progress bar driven by app, map, renderer and frame milestones.
- Preserved the camera and island entrance timing, removed the loader after its fade and skipped motion when requested.
- Opened Projects after six seconds of visible map loading or a failed map import, with late map recovery.
- Added a reload link if the app script takes more than twelve seconds to start.
- Documented startup in the handoff and checked desktop, throttled mobile, reduced motion and failed or stalled requests in Chrome.
- Added a slow, staggered float to the cloud sea that settles when reduced motion is enabled.

## 2026-12-21

- Lowered the cloud sea by another world unit for more clearance below the islands and updated its documented height.

- Lowered the cloud sea by 0.75 world units to expose more of the floating islands.
- Accelerated the waterfall, softened its moving foam streaks and turned existing drops into splashes at the mist line.
- Gave the pond stronger travelling ripples on the reduced-motion-aware scene clock.
- Documented cloud clearance and water animation in the README.

- Added five adaptive quality tiers with display pixel budgets, hardware hints and sustained frame-time checks.
- Limited MSAA to high-end starts and scaled shadow resolution and refresh rates down to zero on low tiers.
- Kept emissive lights while trimming point lights, terrain shaders and optional particles on smaller devices.
- Batched animated figure parts and ghosts and skipped the resident stencil pass when the outline is hidden.
- Folded foliage and decorations into low-end terrain, skipped back faces by camera direction and shared the wind clock.
- Enabled frustum culling for static voxel meshes and packed terrain vertex data into smaller buffers.
- Replaced the cloud sea's identity matrices with shader instance IDs and simplified billow slopes, walls and mist.
- Drew the sky behind opaque geometry and skipped daytime star and meteor calculations.
- Throttled idle animation and suspended hidden, covered and settled reduced-motion scenes with input wake-up.
- Limited bridge transform uploads and skipped redundant map pin and ghost button updates.
- Kept stationary island pins clickable when a ghost target overlaps them.
- Deferred the optional GLB loader, released the WebGL 2 probe context and bounded the loading overlay wait.
- Added a Playwright production profiler and documented the performance results and scene workflow.
- Merged "Above the Weather" into `main` and deployed it to reboo.win; updated the handoff and README to match.
- Shipped the adaptive quality and profiling work to reboo.win; README now documents `npm run profile` and [PERFORMANCE.md](PERFORMANCE.md).
- Added a full-detail rule for reports, reviews and audits to the agent handoff.

Phone quality and smoothness:

- Restored sharp resolution, sun shadows, painted terrain, turf, antialiasing and particles on phones and laptops.
- Stopped treating every iPhone as a budget phone, and stopped mistaking a 30 Hz Low Power Mode display for a slow scene.
- Replaced the 20 FPS idle with 60, easing to an even 30 after 20 seconds without input.
- Fixed tiers for the whole visit; load now lowers resolution in small steps, recovers by itself, and gives it back if it did not help.
- Painted the sky and mist once per brush stroke into a small texture.
- Computed cloud heights, walls and self-shadow once per block instead of once per corner.
- Merged each island's terrain, props, grass, vines, lava and lanterns into one draw below the `high` tier.
- Baked lamplight into the islands below the `high` tier.
- Fitted the shadow map to the sun's height and simplified its filter.
- Drew all bridges in one call, trimmed figure batches, and skipped small features on off-screen islands.
- Extended the profiler with GPU time, idle rate, an iPhone profile, a 30 Hz mode and comparison of other checkouts, and rewrote [PERFORMANCE.md](PERFORMANCE.md) with new results.
- Restored resolution recovery on untouched pages, matched lantern colours across tiers and sharpened the software tier.
- Updated the handoff's cloud sea note and pushed the phone quality and smoothness work to reboo.win.

"Above the Weather":

- Replaced the separate cloud bands with a rolling voxel cloud sea that catches the islands' shadows and hides their roots.
- Added a continuous time of day (dawn, midday, golden hour, sunset, night) with one matching sun, sky, cloud and lamp palette; the site opens at golden hour.
- Repainted the sky as two wrapping strips of distant cloud.
- Swapped the Summit and Workshop cells and re-stepped the elevations so the tallest landmarks stand at the back.
- Painted voxel surfaces with pixel grain, lit edges and overhanging turf, and grouped ground colours into soft patches.
- Rebuilt the Beacon as a lighthouse with a turning lamp and a pelican postmaster.
- Added wind-blown grass and flowers, drifting cherry petals, a streaming summit flag, a playable-looking arcade screen, and mist where the falls land.
- Added a post-runner who delivers to every connected island over the bridges and stepping stones.
- Added a smith, an owl, a goat, a cat, ducks and an arcade player, and turned the birds into gulls.
- Added a whale that travels under the clouds and surfaces about every half minute.
- Sat the arcade player on a stool at full size, with a joystick and buttons that move under their hands.
- Made the cloud sea fill the screen at every window size, zoom, angle and pan, and let the setting sun sink into the mist instead of being cut off.
- Hid a ghost named Boo on every island, with a log, hints, and sky lanterns once all are found.
- Added an arrival: islands surface through the clouds as the camera settles.
- Redesigned the interface as hour-tinted boards and airmail letters with stamps and postmarks, and replaced the day/night button with a draggable sun dial.
- Fixed Map and Reset view freezing the camera after the view had been turned.
- Made turning the view comfortable: the sky, sun and far clouds hold still, the cloud sea turns as one solid piece with the islands and dissolves into mist, and clouds drift and the idle sway are slower.
- Kept the pond, arch, pines and cacti from blocking the opening view of each island.

## 2026-12-16

- Merged Sky Post into `main` and updated the handoff to say it is no longer local-only.
- Gave the garden waterfall layered currents, moving highlights and falling droplets visible from both sides.
- Changed the top-left signature to Portfolio.
- Connected Summit’s lava to the crater and replaced floating blocks with a tapered, animated flow and falling droplets.
- Created the local Sky Post experiment and documented its scene and UI conventions.
- Reframed the six islands with wider gaps, stepped elevations and varied cliff depths.
- Replaced the continuous idle turn with a short sweep and added a reset view.
- Added a painted pixel horizon, sun, crescent moon, stars and occasional meteor.
- Rebalanced sunlight, moonlight, sky fill and cliff colors for clearer silhouettes.
- Softened foreground clouds and reduced the debris beneath islands.
- Built a drifting mail balloon that opens Contact and added a postbox and parcels to the Beacon.
- Converted the cottage into a working windmill with flower boxes and a clear view of Jimmy.
- Added cherry trees and a flowing cliffside spring to the Library.
- Added a striped tent, lights, flowers and wooden prize ducks to Side Quests.
- Recolored the Workshop roof and chimney and planted a flag on the volcanic Summit.
- Added windblown pennants to the existing rope bridge instances.
- Replaced wireframe boxes with keyboard-accessible island markers that separate at tight angles.
- Added map zoom and label controls and touch instructions.
- Illustrated a shared set of pixel stamps for the header, markers, lists, drawers and latest postcard.
- Updated the page title, loading screen and day and night interface colors.
- Reframed detail views for portrait sheets and landscape side panels.
- Updated the Projects and Timeline views and the WebGL fallback directory.
- Saved five matched desktop and mobile screenshot pairs in the local review gallery.

## 2026-12-06

- Stopped clouds from clumping: each cloud enters at the roomiest of several spots (further upwind when crowded), faster clouds ease off behind slower ones in their lane, neighbours cycle through six shape variants, and the outer layers are a little sparser (low 18, high 11) so every cloud keeps clear space around it.
- Made the cloud stream livelier in all three layers: about 70 % faster with slow per-cloud gusts, longer travel so clouds enter and leave beyond the view (a few more clouds keep the density), fades only off-screen, and each re-entry gets a random gap, size and heading.
- Turned the About Me follow camera's line-of-sight moves into small, smooth adjustments: at most ~36° each and never beyond 60° of its home angle, only when he is mostly hidden (a hidden foot or shoulder is fine), drifting back home once that view shows him well; no more half turns.
- Smoothed the About Me follow camera further: gentler turns (peak under 40°/s), no see-sawing (a turn under way keeps its direction and turning back costs extra), small partial cover must last 0.3 s before it reacts, and the walk lead swings round slowly when he changes direction.
- Made the About Me follow camera react the moment any part of the character is hidden: visibility now samples his full width, checks run 20× a second (also mid-turn, re-aiming without a jerk), turns ease in and out along a smooth S-curve (halfway through a 45° turn at ~0.7 s, peaking around 45°/s), and it resumes 1 s after the visitor stops steering.
- Raised the plains cottage one block onto a level plot so its windows sit at the character's head height; its door path now steps down a single block, and biome extra routes may set a start height.
- Made the About Me follow camera anticipate cover: it reads the character's upcoming route and turns before he walks behind the cottage or trees, reacts faster when he is hidden, and turns a little quicker.
- Added a crisp white see-through outline of the character, in the spirit of Minecraft's glowing effect, that traces him only where walls, roofs or trees hide him while About Me is open; enabled the stencil buffer for it.
- Kept the About Me character in sight: when trees, the cottage or another island hide him for a moment, the follow camera orbits or tilts slightly to the nearest clear view, and never while the visitor is steering.
- Added a cinematic follow camera on About Me: it flies in on a soft spring, pushes in about 2x, and keeps the character centred in the space beside the drawer as he walks, idles and waves.
- Hid the selection outline on About Me while the camera follows the character.
- Taught the camera rig to glide its target height, so leaving the follow view eases back to the normal framing.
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
