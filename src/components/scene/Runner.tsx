import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { COLUMNS as N, VOXEL, bridgeLinks, chunks, getChunk } from '../../data/loadChunks';
import { OVERLAP, PLANK_T, allLinks, deckPoint, stonePoint, type Link } from './Bridges';
import { Part, Person, b, emptyRig, personParts, turnTo, useParts, type Rig } from './features/Figure';
import { cellOf, centre, chaikin, routesFrom, walkGrid, yawTo, type Pt } from './features/walk';
import { chunkLayout, type ChunkLayout } from './layout';
import { chunkOffsets, motionScale, sceneDt, sceneTime, smoothstep01 } from './motion';

/**
 * The post-runner: the reason the bridges exist. One endless round of every connected island, starting from the
 * lighthouse: jog across the rope bridges (which sag underfoot), hop the stepping stones, wind up the path to each
 * clearing, hold up a letter, and go. The route is worked out once from the same data that builds the islands, so new
 * islands join the round by themselves.
 */

const SPEED = 1.05;
const HOP_S = 0.46;
const REST_S = 0.1;
const STOP_S = 3.2;
/** The deck's surface stands this far above the landings; he steps up and down it over `STEP_UP` of the way. */
const DECK = PLANK_T / 2;
const STEP_UP = 0.2;

type Act =
  | { kind: 'walk'; at: ChunkLayout; pts: Pt[]; cum: number[] }
  | { kind: 'stop'; at: ChunkLayout; p: Pt; face: number }
  | { kind: 'bridge'; link: Link; forward: boolean; length: number }
  | { kind: 'stones'; link: Link; forward: boolean };

const polyline = (at: ChunkLayout, pts: Pt[]): Act => {
  const cum = [0];
  for (let n = 1; n < pts.length; n++) cum.push(cum[n - 1] + Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]));
  return { kind: 'walk', at, pts, cum };
};

function plan(): Act[] | null {
  const links = allLinks();
  if (links.length === 0) return null;
  const edges = new Map<string, { to: string; link: Link; forward: boolean }[]>();
  const add = (from: string, to: string, link: Link, forward: boolean) => edges.set(from, [...(edges.get(from) ?? []), { to, link, forward }]);
  for (const l of links) {
    add(l.a, l.b, l, true);
    add(l.b, l.a, l, false);
  }
  const home = chunks.find((c) => c.category === 'contact' && edges.has(c.id))?.id ?? links[0].a;

  // Visit every island once, always by the shortest way there, then go home.
  const hops = (from: string, wanted: (id: string) => boolean) => {
    const back = new Map<string, { from: string; edge: { to: string; link: Link; forward: boolean } } | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const id = queue.shift()!;
      if (id !== from && wanted(id)) {
        const out: { to: string; link: Link; forward: boolean }[] = [];
        for (let q = back.get(id); q; q = back.get(q.from)) out.unshift(q.edge);
        return out;
      }
      for (const e of edges.get(id) ?? []) {
        if (back.has(e.to)) continue;
        back.set(e.to, { from: id, edge: e });
        queue.push(e.to);
      }
    }
    return [];
  };
  const seen = new Set([home]);
  const tour: { to: string; link: Link; forward: boolean }[] = [];
  let here = home;
  for (;;) {
    const leg = hops(here, (id) => !seen.has(id));
    if (leg.length === 0) break;
    tour.push(...leg);
    here = leg[leg.length - 1].to;
    seen.add(here);
  }
  if (here !== home) tour.push(...hops(here, (id) => id === home));
  if (tour.length === 0) return null;

  const grids = new Map<string, ReturnType<typeof walkGrid>>();
  const acts: Act[] = [];
  const delivered = new Set<string>();
  for (let n = 0; n < tour.length; n++) {
    const leg = tour[n];
    acts.push(
      leg.link.style === 'bridge'
        ? { kind: 'bridge', link: leg.link, forward: leg.forward, length: Math.hypot(leg.link.bx - leg.link.ax, leg.link.bz - leg.link.az, leg.link.by - leg.link.ay) }
        : { kind: 'stones', link: leg.link, forward: leg.forward },
    );
    const next = tour[(n + 1) % tour.length];
    const chunk = getChunk(leg.to);
    if (!chunk || chunk.model) return null;
    const at = chunkLayout(chunk);
    const { data } = at;
    const grid = grids.get(leg.to) ?? walkGrid(data);
    grids.set(leg.to, grid);
    // From the end of one link, inland, to the start of the next.
    const door = (link: Link) => {
      const l = data.landings.find((q) => bridgeLinks[q.link] && q.link === link.index);
      if (!l) return null;
      const edge: Pt = [l.x - l.nx * OVERLAP, l.z - l.nz * OVERLAP];
      for (let d = 0.75; d <= 2.6; d += 0.25) {
        const cell = cellOf(l.x - l.nx * d, l.z - l.nz * d);
        if (cell >= 0 && grid.ok[cell]) return { edge, cell };
      }
      return null;
    };
    const enter = door(leg.link);
    const leave = door(next.link);
    if (!enter || !leave) return null;
    const from = routesFrom(grid, enter.cell);
    if (!from.reachable(leave.cell)) return null;
    const smooth = (pts: Pt[]) => {
      const s = chaikin(pts);
      return grid.clear(s) ? s : pts;
    };
    if (delivered.has(leg.to)) {
      acts.push(polyline(at, [enter.edge, ...smooth(from.path(leave.cell)), leave.edge]));
      continue;
    }
    delivered.add(leg.to);
    // The doorstep: the walkable spot nearest the clearing's centre, but not on top of whatever stands there.
    const hub: Pt = [data.anchor[0], data.anchor[2]];
    let step = -1;
    let best = Infinity;
    for (let c = 0; c < N * N; c++) {
      if (!grid.ok[c] || !from.reachable(c)) continue;
      const q = centre(c);
      const d = Math.hypot(q[0] - hub[0], q[1] - hub[1]);
      if (d > 0.8 && d < best) {
        best = d;
        step = c;
      }
    }
    if (step < 0) step = leave.cell;
    const p = centre(step);
    acts.push(polyline(at, [enter.edge, ...smooth(from.path(step))]));
    acts.push({ kind: 'stop', at, p, face: yawTo(p, hub) });
    acts.push(polyline(at, [...smooth(routesFrom(grid, step).path(leave.cell)), leave.edge]));
  }
  // Begin on the doorstep of the first island, not on the bridge.
  return acts;
}

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

export function Runner() {
  const acts = useMemo(plan, []);
  const root = useRef<THREE.Group>(null);
  const letter = useRef<THREE.Group>(null);
  const scarf = useRef<THREE.Group>(null);
  const rig = useRef<Rig>(emptyRig());
  const parts = useParts(() => ({
    ...personParts({ skin: 0xf0bd92, hair: 0x9c4a2a, top: 0x2f6fb0, trim: 0x24558c, legs: 0xf0dfc0, shoes: 0xb5502f,
      onHead: [b([0, 0.225, 0], [0.235, 0.05, 0.235], 0x2f6fb0), b([0, 0.255, -0.01], [0.17, 0.03, 0.17], 0x2f6fb0), b([0, 0.21, 0.13], [0.2, 0.02, 0.08], 0x1f4678), b([0, 0.23, 0.12], [0.045, 0.045, 0.012], 0xffc64d), b([0.0, 0.05, -0.13], [0.07, 0.16, 0.05], 0x9c4a2a)],
      onTorso: [b([0.13, 0.25, -0.01], [0.09, 0.15, 0.17], 0xb5703a), b([0.18, 0.285, -0.01], [0.012, 0.09, 0.175], 0x8a4f28), b([0.182, 0.25, -0.01], [0.012, 0.03, 0.04], 0xffc64d), b([0, 0.36, 0.066], [0.27, 0.03, 0.01], 0x8a4f28, 0.75), b([0, 0.425, 0.01], [0.21, 0.05, 0.16], 0xffc64d)] }),
    scarf: [b([0, 0, -0.07], [0.07, 0.045, 0.14], 0xffc64d), b([0.01, -0.005, -0.19], [0.065, 0.04, 0.11], 0xf0a93a), b([-0.01, 0, -0.28], [0.06, 0.035, 0.08], 0xffc64d)],
    letter: [b([0, 0, 0], [0.24, 0.16, 0.03], 0xfffbec), b([0.055, 0.03, 0.017], [0.13, 0.02, 0.006], 0xd8473f, -0.6), b([-0.055, 0.03, 0.017], [0.13, 0.02, 0.006], 0xd8473f, 0.6), b([0, -0.01, 0.02], 0.045, 0xd8473f)],
  }));
  const sim = useRef({ n: 1, t: 0, y: NaN, yaw: 0, stride: 0, run: 0 });

  useFrame(() => {
    const g = root.current;
    const r = rig.current;
    if (!acts || !g || !r.body || !r.head || !r.armL || !r.armR || !r.legL || !r.legR || !letter.current || !scarf.current) return;
    const s = sim.current;
    const ms = motionScale.current;
    const dt = sceneDt.current * ms;
    const act = acts[s.n];
    s.t += dt;
    let moving = 0;
    let air = 0;
    let hold = 0;
    /** Seconds past the end of this act, carried into the next so he never stalls for a frame. */
    let over = -1;
    let yaw = s.yaw;
    const from = _p.copy(g.position);

    if (act.kind === 'walk' || act.kind === 'stop') {
      const [ox, oy, oz] = act.at.origin;
      const lift = chunkOffsets.get(act.at.chunk.id)?.y ?? 0;
      let p: Pt;
      if (act.kind === 'stop') {
        p = act.p;
        yaw = act.face;
        hold = smoothstep01((s.t - 0.35) / 0.35) * (1 - smoothstep01((s.t - STOP_S + 0.5) / 0.3));
        over = s.t - STOP_S;
      } else {
        const total = act.cum[act.cum.length - 1];
        const d = Math.min(total, s.t * SPEED);
        let i = 1;
        while (i < act.cum.length - 1 && act.cum[i] < d) i++;
        const k = (d - act.cum[i - 1]) / (act.cum[i] - act.cum[i - 1] || 1);
        const [a, c] = [act.pts[i - 1], act.pts[Math.min(i, act.pts.length - 1)]];
        p = [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k];
        yaw = yawTo(a, c);
        moving = 1;
        over = s.t - total / SPEED;
      }
      const cell = cellOf(p[0], p[1]);
      const ground = cell >= 0 && act.at.data.mask[cell] ? act.at.data.heights[cell] * VOXEL : 1.5;
      s.y = Number.isNaN(s.y) || ms === 0 ? ground : THREE.MathUtils.damp(s.y, ground, 13, dt);
      g.position.set(ox + p[0], oy + s.y + lift, oz + p[1]);
    } else if (act.kind === 'bridge') {
      const f = Math.min(1, (s.t * SPEED) / act.length);
      deckPoint(act.link, act.forward ? f : 1 - f, g.position);
      g.position.y -= DECK * (1 - smoothstep01((Math.min(f, 1 - f) * act.length) / STEP_UP));
      moving = 1;
      over = s.t - act.length / SPEED;
      yaw = Math.atan2(g.position.x - from.x, g.position.z - from.z);
      s.y = 1.5;
    } else {
      // Landing → stone → stone → landing.
      const count = act.link.stones + 1;
      const beat = HOP_S + REST_S;
      const i = Math.min(count - 1, Math.floor(s.t / beat));
      const k = Math.min(1, Math.max(0, (s.t - i * beat - REST_S) / HOP_S));
      const at = (n: number) => (act.forward ? n - 1 : act.link.stones - n);
      stonePoint(act.link, at(i), _p);
      stonePoint(act.link, at(i + 1), _q);
      if (i === 0) _p.y -= DECK;
      if (i === count - 1) _q.y -= DECK;
      yaw = Math.atan2(_q.x - _p.x, _q.z - _p.z);
      g.position.lerpVectors(_p, _q, k);
      g.position.y += Math.sin(Math.PI * k) * 0.3;
      air = Math.sin(Math.PI * k);
      over = s.t - count * beat;
      s.y = 1.5;
    }
    if (over >= 0) {
      s.n = (s.n + 1) % acts.length;
      s.t = over;
    }
    g.visible = [...chunkOffsets.values()].every((o) => o.ready);

    s.yaw = turnTo(s.yaw, yaw, 9, dt);
    g.rotation.y = s.yaw;
    s.run = THREE.MathUtils.damp(s.run, moving, 9, dt);
    s.stride += dt * 13 * s.run;
    const swing = Math.sin(s.stride) * s.run;
    r.legL.rotation.x = swing * 0.85 + air * 0.9;
    r.legR.rotation.x = -swing * 0.85 - air * 0.5;
    r.armL.rotation.x = -swing * 0.8 - air * 1.6;
    r.armR.rotation.x = swing * 0.8 * (1 - hold) - air * 1.6 - hold * 2.9;
    r.body.rotation.x = 0.13 * s.run;
    r.body.position.y = Math.abs(Math.cos(s.stride)) * 0.035 * s.run;
    r.head.rotation.x = -0.08 * s.run - hold * 0.3;
    r.head.rotation.y = hold * 0.4 * Math.sin(sceneTime.current * 2);
    scarf.current.rotation.x = 0.9 - 0.85 * Math.max(s.run, air) + 0.12 * ms * Math.sin(sceneTime.current * 11);
    scarf.current.rotation.y = 0.2 * ms * Math.sin(sceneTime.current * 7);
    letter.current.visible = hold > 0.02;
    letter.current.position.set(-0.13, 0.78 + 0.05 * Math.sin(sceneTime.current * 5) * hold, 0.05);
    letter.current.scale.setScalar(Math.max(0.001, hold));
    letter.current.rotation.y = 0.3 * Math.sin(sceneTime.current * 3);
  });

  if (!acts) return null;
  return (
    <group ref={root} name="runner" visible={false}>
      <Person rig={rig} parts={parts} />
      <group ref={scarf} position={[0.03, 0.43, -0.07]}><Part geometry={parts.scarf} /></group>
      <group ref={letter}><Part geometry={parts.letter} /></group>
    </group>
  );
}
