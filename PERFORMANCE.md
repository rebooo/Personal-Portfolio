# Rendering performance

Measured December 21, 2026 against commit `28fb1aa`. The target is a 16.67 ms frame during interaction. An average above 60 FPS can still hide stutter. The 95th percentile shows how often a slow frame is likely to be noticeable.

## What changed

- **CPU draw submission.** A separate Chrome CPU trace on the 8× profile showed repeated material setup, vertex array binds, matrix uniforms and draw calls. The keepers, runner, resident body, stencil mask and ghosts now share batches by material, render order and shadow behavior. Their transforms still follow the original rigs. The outline mask sleeps when invisible. Three falls back to multiple draws on devices without `WEBGL_multi_draw`.
- **Geometry.** Static voxel meshes use frustum culling. Low and minimal starts merge props, grass and vines into each island and omit downward faces. Four index ranges skip back faces during orbit, with the full range near the axes to allow for bob and tilt. This trades some index memory for fewer submitted vertices. A 32-angle pixel comparison against the full index range matched exactly across all six islands. The other tiers keep animated foliage. Wind uniforms update once per frame.
- **Lighting and fill rate.** The original sun could redraw a 4096² shadow map every frame. The new cadence depends on tier, and the shadow refreshes immediately while the sun moves. The two lowest tiers disable shadow passes. Only high starts request MSAA. Mobile and lower use matte terrain, baked ambient occlusion and emissive props without local point lights. The original DPR already had a 1.75 cap. The new caps also constrain total pixels. UI and text stay at native resolution. There was no post-processing chain to remove.
- **Clouds and sky.** Instance IDs replace 90,000 identity matrices, saving 5.76 MB of typed-array storage plus the corresponding GPU buffer. Each vertex evaluates one analytic height and gradient over the six roots and whale, replacing three loops over 14 slots. Larger cells reduce the low-tier block count. Shorter side walls reduce overdraw, mist samples the sky only where visible, and mobile and lower skip the extra cloud self-shadow samples. The sky draws at far depth after opaque surfaces and skips star and meteor math during daylight.
- **Animation work.** Bridge transforms update at most about 30 times per second. Pin and ghost buttons skip redundant style updates. Stationary pins stay above invisible ghost targets. Low and minimal drop drifting debris, motes, petals, critters, smoke and ember particles. The islands, bridges, ghosts, characters, birds, whale, day cycle and camera controls remain.
- **Asset and startup work.** Terrain stores normals and face UVs in bytes and linear colours and turf in normalized 16-bit attributes. Painted solid vertices use 35 bytes instead of 64, excluding indices. Mobile and lower starts skip the paint attributes and use 21 bytes. The optional GLB loader is now a separate chunk. In the instrumented builds, the shell and map together dropped from 469,890 to 452,945 bytes when gzipped locally. This portfolio uses procedural geometry and compressed WOFF2 fonts, with no large images, videos or models to transcode. The WebGL 2 preflight releases its context, unsupported devices open Projects directly, and the loading curtain has a 1.2-second escape condition after its first frame.

## Adaptive rendering

| Tier | DPR cap | Pixel budget | Sun shadow | Target refresh | Cloud cell |
| --- | ---: | ---: | ---: | ---: | ---: |
| High | 1.75 | 4,000,000 | 4096² | 30 Hz | 0.80 |
| Balanced | 1.25 | 1,500,000 | 1536² | 15 Hz | 0.95 |
| Mobile | 1.25 | 800,000 | 1024² | 8 Hz | 1.10 |
| Low | 1.00 | 540,000 | Off | — | 1.25 |
| Minimal | 0.75 | 320,000 | Off | — | 1.85 |

Graphics hints, touch, logical cores and reported memory set the initial ceiling. For example, software GL starts at minimal and a four-core device starts at low. Two consecutive active windows averaging over 18 ms reduce quality. Twelve windows below 17 ms allow a one-step recovery up to the original ceiling. Each window covers about 650 ms, with a cooldown after a change. Mesh topology and the WebGL context's MSAA setting stay fixed to avoid rebuilding the scene.

Fiber advances at browser cadence during input and camera settling. After 3.5 seconds of inactivity, ambient motion sleeps for 26 or 43 ms between requests, depending on quality. The actual idle rate also depends on display timing and render cost. Hidden tabs pause immediately. List views and reduced motion stop after settling. Store changes and input wake the scene. Idle and hidden intervals are excluded from adaptive measurements.

## Measurements

The 8× CPU-throttled map ran **2.4× faster** at the median. Map draws fell 73%. The software-only map still exceeded the 16.67 ms budget. The tests do not establish a 100× speedup or guarantee 60 FPS on physical phones and laptops. The phone's ready signal was 60 ms later in its single run despite faster interaction.

### Map orbit

Each pair shows before → after. Frame times are in milliseconds.

| Profile | FPS | Mean ms | p95 ms | Draws/frame | Triangles/frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | 477.2 → 478.0 | 2.10 → 2.09 | 2.4 → 2.3 | 228 → 91 | 120,067 → 95,544 |
| Laptop · 4× CPU | 120.5 → 273.5 | 8.30 → 3.66 | 11.0 → 4.7 | 219 → 91 | 117,690 → 79,285 |
| Phone · 4× CPU | 145.9 → 300.3 | 6.85 → 3.33 | 8.4 → 4.7 | 217 → 90 | 125,153 → 73,985 |
| Budget phone · 8× CPU | 51.4 → 125.3 | 19.45 → 7.98 | 30.3 → 11.4 | 229 → 61 | 138,370 → 52,572 |
| Software · 8× CPU | 2.2 → 50.5 | 447.20 → 19.82 | 819.3 → 35.7 | 231 → 61 | 147,749 → 39,254 |

### Resident close-up

Each pair shows before → after. Frame times are in milliseconds.

| Profile | FPS | Mean ms | p95 ms | Draws/frame | Triangles/frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | 479.7 → 479.7 | 2.08 → 2.08 | 2.4 → 2.2 | 184 → 73 | 74,856 → 43,568 |
| Laptop · 4× CPU | 170.6 → 324.9 | 5.86 → 3.08 | 7.1 → 3.8 | 184 → 73 | 74,783 → 39,326 |
| Phone · 4× CPU | 171.8 → 331.3 | 5.82 → 3.02 | 7.2 → 4.1 | 182 → 74 | 77,292 → 39,771 |
| Budget phone · 8× CPU | 82.8 → 158.5 | 12.08 → 6.31 | 15.3 → 7.9 | 183 → 50 | 78,160 → 26,084 |
| Software · 8× CPU | 3.0 → 71.6 | 337.45 → 13.97 | 629.0 → 23.8 | 184 → 49 | 77,006 → 22,577 |

### Test settings and startup

The startup column shows milliseconds from navigation to the scene-ready signal on localhost. This includes the loading curtain logic. It does not measure network download speed or the end of the arrival animation.

| Profile | CSS pixels / DPR | Cores / GB hints | Canvas before → after | Tier | Ready ms |
| --- | --- | --- | --- | --- | ---: |
| Desktop | 1920×1080 / 1 | 16 / 8 | 1920×1080 → 1920×1080 | high | 1648 → 1297 |
| Laptop · 4× CPU | 1366×768 / 1.25 | 8 / 8 | 1707×960 → 1633×918 | balanced | 1598 → 1233 |
| Phone · 4× CPU | 390×844 / 3 | 8 / 4 | 682×1477 → 487×1055 | mobile | 1509 → 1569 |
| Budget phone · 8× CPU | 360×800 / 2 | 4 / 2 | 630×1400 → 360×800 | low | 3506 → 2933 |
| Software · 8× CPU | 360×800 / 2 | 4 / 2 | 630×1400 → 270×600 | minimal | 21604 → 3026 |

The budget phone results use the median of three runs for each metric. Map throughput ranged from 35.1 to 61.7 FPS before and 124.5 to 134.5 FPS after. The software stress case compares one baseline with the median of three optimized runs (59.5, 47.8, 50.5 map FPS). A further trial removing grass, halo sprites and waterfall mist from the minimum tier reduced draws but left median map throughput essentially unchanged (50.3 versus 50.5 FPS). Those details remain. The other profiles use one run per build. Treat small differences as noise.

## Method and limits

- Windows, Ryzen 7 7800X3D, GeForce RTX 4070 Ti, headless Chrome 157.0.8103.51 using ANGLE D3D11. Only the desktop was physical hardware. The laptop and phones used Chrome CPU throttling, viewport, touch, DPR and hardware hints on that same GPU. SwiftShader used CPU rasterization as a separate stress case. None of these simulate a physical phone's thermals, memory bandwidth, touch latency or display compositor.
- Both builds used the same local production harness with the development probe switched on only for profiling. It waits for scene readiness, allows five seconds for arrival, warms up the orbit for two seconds, then rotates for six seconds on the map and four seconds in the resident view after a 2.2-second focus transition. The camera follows a sinusoidal ±0.7 radian target. The runner, clouds, ghosts and other animations continue, so totals vary. Very slow runs can still be finishing arrival.
- Timing is wall time between Three.js scene render callbacks, including CPU work and browser scheduling. FPS is 1000 divided by the mean interval. These numbers measure submission cadence. Display presentation and GPU completion were not timed separately. The desktop run approached a 480 Hz ceiling. Calls and triangles are mean Three.js counters per frame, including shadow passes when rendered. Benchmarking excludes screenshots, startup and the separate CPU trace.
- Development checks covered click-to-focus, zoom, reset, resize, night lighting, list suspension, reduced motion, a simulated visibility event and recovery, tier descent under injected 27 ms stalls and recovery after removing them, and the no-WebGL Projects fallback. The settled list, hidden simulation and settled reduced-motion checks each reported zero additional scene frames.

## Reproduction

Run `npm ci`, then `npm run profile` with Chrome installed. Use `npm run profile -- budget` for one profile. Set `CHANNEL=msedge` to use installed Edge. Set `SOFTWARE=1` to run SwiftShader, `SHOTS=1` to save screenshots or `CPU_PROFILE=1` to collect a separate CPU trace. Tracing affects timing. PowerShell uses `$env:SOFTWARE='1'` and `Remove-Item Env:SOFTWARE` to set and clear that option.

Each run replaces `node_modules/.tmp/profile/`, which contains the instrumented build and `results.json`. Save results elsewhere before rerunning. The public build uses `npm run build` and excludes the probe. For a baseline comparison use the same profiler and dependency versions with the earlier application source.
