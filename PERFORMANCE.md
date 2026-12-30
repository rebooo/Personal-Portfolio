# Rendering performance

Measured December 21, 2026. Three builds: **original** (`28fb1aa`, before any tiers), **previous** (`846bb3b`, the first adaptive release) and **now**. The target is a 16.67 ms frame, and a picture that still looks like the original.

## What was wrong with the first adaptive release

- **Every iPhone was treated as a budget phone.** Safari reports at most four cores and hides memory, which matched the `low` tier: 1× resolution on a 3× screen, no shadows, no surface paint, no antialiasing.
- **A 30 Hz display looked like a slow scene.** Under Low Power Mode every frame takes 33 ms, so quality fell to `minimal` (292 × 633 on an iPhone) and could never recover.
- **The scene idled at about 20 FPS.** 3.5 seconds after the last touch, a timer slowed everything down, including the camera following the resident.
- **Changing tier mid-visit recompiled shaders** (lights, shadows and materials all changed) and cleared the canvas a frame early.

## What the renderer does now

- **Sky and mist.** The sky is painted in 270 rows of square strokes, so it is computed once per stroke into a small texture, about 20 times a second. The screen and the mist over the sea only look it up. (`Sky.tsx`, `pass.ts`)
- **Cloud sea.** Height, slope, walls and self-shadow are computed once per block in a small texture pass instead of once per corner, which cut the texture reads per block from 168 to 38 and let phones have full-size blocks and self-shadowing. (`CloudSea.tsx`)
- **One draw per island.** Below `high`, voxels, props, grass, vines, lava, lanterns and runes are one mesh and one Lambert material that keeps the original paint, turf and wind. Index ranges skip faces turned away from the camera. (`mesher.ts`, `VoxelMeshes.tsx`)
- **Baked lamplight.** Below `high`, the campfire, lanterns, furnace and lighthouse light their island through a vertex attribute instead of point lights evaluated for every lit pixel. (`lamps.ts`)
- **Shadows.** On everywhere except software rendering. The map is a strip fitted to the sun's height, and four fixed taps replace five noisy ones that needed ten sines and cosines. (`Lighting.tsx`, `shadows.ts`)
- **Less work per draw.** Figures share batches without per-limb culling, bridges are one instanced mesh, off-screen islands stop sending their small features, and batched and instanced casters have their own depth materials (sharing one made Three look up a shader again on every switch).
- **Antialiasing** is on for every device with a real GPU. Phones resolve it inside the tile.

## Tiers

Chosen once from the GPU name, pointer type, cores and memory. Materials, lights and meshes never change afterwards.

| Tier | DPR cap | Pixel budget | Lowest DPR | Sun shadow | Refresh | Cloud block | Typical device |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| High | 1.75 | 4,000,000 | 0.8 | 4096 × 3072 | 60 Hz | 0.80 | Gaming PC, Apple M-series in Chrome |
| Balanced | 1.5 | 2,100,000 | 0.8 | 2048 × 1536 | 30 Hz | 0.80 | Laptop |
| Mobile | 2 | 1,600,000 | 1.1 | 2048 × 1536 | 30 Hz | 0.80 | iPhone, recent Android |
| Low | 1.5 | 900,000 | 1 | 1024 × 768 | 20 Hz | 0.95 | Budget phone, old laptop |
| Minimal | 1 | 320,000 | 0.75 | Off | – | 1.60 | No GPU |

**Under load** only the resolution moves: 100, 86, 73, then 60 %. The last step also hides drifting particles, refreshes shadows at 8 Hz and enlarges cloud blocks. Five empty frames behind the loading screen time the display. A slow spell that looks like a 30 Hz cap is timed once more, at most once a minute: when the view rests, or with three frames after three seconds of steady movement. So a cap costs no quality. If the last step brings no improvement, pixels were not the problem and the resolution goes back up. Recovery needs four steady seconds, and longer each time it fails.

**Pacing.** Full display rate while touched. At rest, displays of 120 Hz and up draw every second or third frame and slower ones draw every frame, so 60 to 120 Hz screens never fall below 60. Hidden tabs, lists and settled reduced motion draw nothing.

## Measurements

Medians of three interleaved rounds, taken just before the last small fixes (lantern colour, quality recovery, sharper software tier). Each cell reads original → previous → **now**.

### Map, turning

| Profile | FPS | p95 ms | CPU ms | GPU ms | Draws | Canvas |
| --- | --- | --- | --- | --- | --- | --- |
| Desktop | 479 → 479 → **479** | 2.2 → 2.2 → **2.2** | 0.79 → 0.55 → **0.53** | 1.93 → 1.52 → **1.51** | 226 → 91 → **87** | 1920×1080 in all three |
| Laptop · 4× CPU | 163 → 227 → **294** | 7.5 → 5.8 → **4.2** | 4.61 → 3.00 → **2.13** | 4.21 → 1.98 → **0.97** | 227 → 91 → **56** | 1707×960 → 1633×918 → **1707×960** |
| Phone · 4× CPU | 176 → 276 → **332** | 6.5 → 4.4 → **3.7** | 4.52 → 2.62 → **2.08** | 3.58 → 1.38 → **0.74** | 228 → 90 → **56** | 682×1477 → 487×1055 → **780×1688** |
| iPhone · 4× CPU | 174 → 348 → **322** | 6.7 → 3.7 → **4.0** | 4.57 → 1.96 → **2.14** | 3.81 → 0.71 → **0.77** | 228 → 61 → **56** | 682×1477 → 390×844 → **780×1688** |
| Budget phone · 8× CPU | 59 → 131 → **127** | 20.6 → 10.1 → **9.9** | 12.76 → 4.67 → **5.02** | 10.60 → 2.28 → **2.22** | 229 → 61 → **57** | 630×1400 → 360×800 → **540×1200** |

### Resident close-up

| Profile | FPS | p95 ms | GPU ms | Draws |
| --- | --- | --- | --- | --- |
| Desktop | 481 → 481 → **481** | 2.2 → 2.2 → **2.2** | 1.63 → 1.41 → **1.44** | 186 → 73 → **73** |
| Laptop · 4× CPU | 192 → 283 → **320** | 6.2 → 4.3 → **3.7** | 3.04 → 1.09 → **0.69** | 187 → 73 → **56** |
| Phone · 4× CPU | 208 → 308 → **344** | 5.7 → 3.9 → **3.4** | 2.69 → 0.82 → **0.73** | 187 → 74 → **55** |
| iPhone · 4× CPU | 217 → 388 → **351** | 5.1 → 3.0 → **3.3** | 2.58 → 0.35 → **0.67** | 187 → 50 → **55** |
| Budget phone · 8× CPU | 93 → 165 → **143** | 12.0 → 7.1 → **8.9** | 5.71 → 0.88 → **1.52** | 188 → 50 → **57** |

### Other cases

| Case | Original | Previous | Now |
| --- | --- | --- | --- |
| Idle on a 60 Hz phone | 60 FPS | about 20 FPS | 60 FPS |
| iPhone in Low Power Mode (30 Hz) | 682×1477 | 292×633 | 780×1688 |
| No GPU, 8× CPU, map | 2.4 FPS | 50 FPS | 49 FPS (one run after the last change) |
| Ready, iPhone profile | 1906 ms | 1551 ms | 1756 ms |
| Ready, budget profile | 3488 ms | 2924 ms | 3192 ms |
| Ready, desktop, first visit | 1201 ms | 1288 ms | 1729 ms |

The desktop start is slower only while Windows compiles the shaders for the first time. With a warm shader cache it takes about 700 ms, against 630 ms for the previous build.

**This is not 100× faster.** Against the original, frames cost 1.8 to 2.1× less on the emulated laptop and phones at equal or higher resolution on all but the budget phone. Rendering without a GPU is about 20× faster, at a lower resolution. Nothing here was measured on a physical phone.

## Freezes and motion, December 29, 2026

Measured before and after the `smoother-motion` work, with builds alternating and medians of three. Timings are milliseconds on the phone profile (4× CPU) unless noted.

| Case | Before | After |
| --- | ---: | ---: |
| Longest startup task | 845 | 225 |
| Total blocking time at startup | 2075 | 675 |
| Ready | 2778 | 2462 |
| Ready, desktop | 2298 | 1119 |
| Longest task when the news toast appears | 78 | none over 50 |
| First drawer, longest task | 93 | 59 |
| Worst frame gap dragging the dial into night | 39 | 18 |
| Largest turn in one frame of Reset | 30.4° | 1.6° |
| Pin error in a fast drag, desktop / phone, median | 147 / 14 px | 0.4 / 0.1 px |
| Zoom button, largest change in one frame | 25 % | 6 % |
| Idle on a 100 Hz display | 51 FPS | 98 FPS |

- **Frame cost did not fall.** Steady CPU time and draws are about the same as before.
- **Pins are the dearest thing on a moving map.** Hiding them cuts GPU time by about 40 to 50 %. Above 200 FPS the new build costs about 0.5 ms more, because its pins move on every frame. Capped at 60 it does not (about 2.2 ms against 2.8 before).
- **Idle phones draw twice as many frames** after 20 seconds as before, which costs battery.

## Method and limits

- Windows, Ryzen 7 7800X3D, GeForce RTX 4070 Ti, headless Chrome 157 on ANGLE D3D11. Phones and laptop are the same machine with CPU throttling, viewport, touch, DPR, hardware hints and a spoofed GPU name. GPU times compare builds with each other. They do not predict a phone's GPU, memory bandwidth, heat or browser. Safari was not tested.
- Headless Chrome refreshes at about 480 Hz, which is the ceiling the desktop reaches. A real display caps all of these.
- The profiler times every animation frame that draws, counts raw WebGL calls (a multi-draw is one), and times the GPU with `EXT_disjoint_timer_query_webgl2`. The map turns for six seconds and the close-up for four.
- The machine's speed drifts by up to 1.7× over an hour. Only compare builds run back to back.

## Reproduction

`npm run profile` needs a local Chrome. `npm run profile -- iphone budget` picks profiles (`desktop`, `laptop`, `phone`, `budget`, `iphone`). Options are environment variables:

| Variable | Effect |
| --- | --- |
| `RUNS=3` | Repeat and report medians |
| `ROOT=<dir>` | Build and measure another checkout |
| `RAF_CAP=30` | Imitate Low Power Mode |
| `SOFTWARE=1` | Render without a GPU |
| `SHOTS=1` | Save map, close-up and night screenshots |
| `CPU_PROFILE=1` | Save a CPU trace (affects timing) |
| `CHANNEL=msedge` | Use Edge |

Each run replaces `node_modules/.tmp/profile/`. The public build has no probe.
