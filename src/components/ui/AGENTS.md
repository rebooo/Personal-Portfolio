# Page UI

Everything in the DOM: header, drawer, lists, pins, toast. Styles are in `src/atlas.css`; shared state is in `src/state/useWorldStore.ts`.

`arrival.ts` belongs to the loading screen: read [src/arrival/AGENTS.md](../../arrival/AGENTS.md) before changing it. `BooLayer.tsx` is the page half of Boo, covered in [scene/features/AGENTS.md](../scene/features/AGENTS.md).

- `MapPins.tsx` projects the buttons from `ControlsHint.tsx` after each tile publishes its offset. New chunks use their title and biome stamp by default. Keep the drawer breakpoints in `src/atlas.css` and `CameraRig.tsx` aligned.
- UI materials in `src/atlas.css`: `board` (controls, hour-tinted, pixel-cut corners) and `letter` (anything to read, airmail paper with `Postage`).
- UI colours follow the time of day through `data-hour` on `<html>`, set from the clock described in [scene/AGENTS.md](../scene/AGENTS.md).
