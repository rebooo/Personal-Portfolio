// Run with node scripts/check-bee.mjs. Use actual meshed box vertices as an
// independent check on the planner's rotated extents and swept wing clearance.
import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true } });
try {
  const { allLayouts } = await server.ssrLoadModule('/src/components/scene/layout.ts');
  const { boxesGeometry } = await server.ssrLoadModule('/src/components/scene/mesher.ts');
  const { COLUMNS, VOXEL } = await server.ssrLoadModule('/src/data/loadChunks.ts');
  const { BEE_RADIUS, planFlight, flyBee } = await server.ssrLoadModule('/src/components/scene/features/beeFlight.ts');
  const p = new Vector3();
  let gardens = 0;
  for (const { chunk, data } of allLayouts()) {
    const patches = data.features.find(f => f.kind === 'critters')?.butterflies;
    if (!patches?.length) continue;
    gardens++;
    const boxes = [];
    for (let i = 0; i < COLUMNS; i++) for (let j = 0; j < COLUMNS; j++) {
      const x = (i - COLUMNS / 2) * VOXEL, z = (j - COLUMNS / 2) * VOXEL;
      boxes.push(new Box3(new Vector3(x, -Infinity, z), new Vector3(x + VOXEL, data.grid.top(i, j) * VOXEL, z + VOXEL)));
    }
    const geometry = boxesGeometry([...data.flora, ...data.decor, ...data.glowDecor]);
    const vertices = geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i += 24) {
      const box = new Box3();
      for (let j = 0; j < 24; j++) box.expandByPoint(p.fromBufferAttribute(vertices, i + j));
      const sway = Math.abs(data.floraSway[i / 24]?.[0] ?? 0) * 1.38;
      boxes.push(box.expandByVector(new Vector3(sway, 0, sway * 0.35)));
    }
    geometry.dispose();
    const route = planFlight(data, patches);
    let margin = Infinity;
    function check() {
      for (const box of boxes) margin = Math.min(margin, box.distanceToPoint(p) - BEE_RADIUS);
    }
    // 86 circuits cover the joint period of orbit, drift and bob. Test the
    // unlifted route too, since reduced motion can settle at any phase.
    for (let i = 0; i < 86 * 256; i++) {
      const t = i * 2 * Math.PI / (0.86 * 256);
      for (const motion of [0, 1]) {
        flyBee(route, t, motion, p);
        check();
      }
    }
    console.log(chunk.id, 'minimum clearance beyond full wing sphere', margin.toFixed(4));
    assert.ok(margin >= 0.05999, chunk.id + ' lost its clearance margin');
  }
  assert.ok(gardens > 0, 'No flower patches tested');
} finally {
  await server.close();
}
