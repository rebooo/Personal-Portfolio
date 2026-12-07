import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { COLUMNS as N, VOXEL } from '../../../data/loadChunks';
import { boxesGeometry } from '../mesher';
import { useWorldStore } from '../../../state/useWorldStore';
import { FUTURE_SAMPLES, motionScale, residentPose, sceneDt, sceneTime } from '../motion';
import { CELL_EMPTY, columnToLocal, hashString, mulberry32, type ChunkData, type DecorBox, type Rng, type Vec3 } from '../voxel';

/**
 * The owner's small voxel character. It lives on one island (`avatar: true` in chunks.json) and repeats a short,
 * seeded routine:
 *
 *   warm hands at the campfire → stroll to a bridge landing or a lookout near the rim → look around (sometimes wave)
 *   → stroll back to another spot around the fire → repeat.
 *
 * Its walk grid is derived ONCE from the island itself: a column is walkable when nothing solid stands on it (no
 * structure voxels, no decoration taller than a flower, no water) and it is not on the very rim. Routes between the
 * few spots are shortest paths on that 14 × 14 grid (8-neighbour, at most one voxel step up or down), smoothed by
 * corner cutting, so the character never walks through trees, fences or the fire. Feet follow the terrain height,
 * the pose blends between walk, warm, look and wave, and six small meshes share one material. Time advances with
 * `sceneDt × motionScale`, so the character settles into a still, standing pose under reduced motion.
 */

const SKIN = 0xe2b48c;
const HAIR = 0x2b211d;
const HOODIE = 0xd9873f;
const HOODIE_DARK = 0xb86c2c;
const PANTS = 0x2f3b52;
const SHOES = 0x1e1f24;
const EYES = 0x1b1b1f;

const WALK_SPEED = 0.42; // world units / s
const STRIDE = 8.5; // rad / s of the leg swing at full walk
/** Decorations no bigger than this (flowers, pebbles) can be walked over. */
const STEP_OVER = 0.21;
/** Clear head room (voxel layers) required above a walkable column. */
const HEADROOM = 3;
/** Decorations whose underside is higher than this above a column's ground do not block it. */
const HEAD_CLEAR = 0.75;
/** Boxes this thin (door steps, rugs) are walked over. */
const FLAT = 0.06;
/** Body radius kept clear of decorations. */
const BODY_R = 0.1;

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });

/** Spacing (world units along his route) of the upcoming positions published for the follow camera (≈ 0.8 s each). */
const FUTURE_STEP = 0.35;
/** Opacity of the see-through outline while the camera follows him (0 = off). */
const OUTLINE = 1;
/** Outline thickness in CSS px (each body box is grown by this much at the current zoom). */
const OUTLINE_PX = 1.6;
/**
 * The outline only shows where something stands at least this far in front of him (world units, plus a couple of
 * pixels' worth at the current zoom), so the ground at his feet never draws it.
 */
const OUTLINE_BIAS = 0.06;

/**
 * See-through outline, in the spirit of Minecraft's glowing effect: a crisp white contour of him that shows through
 * walls, roofs and canopies, and nowhere else.
 *
 *  1. Mask: his real body boxes mark the stencil (no colour, no depth) – the outline never covers him.
 *  2. Outline: every body box, grown by ~1.6 px at the current zoom, is drawn white wherever the stencil is still
 *     clear AND the world's depth is in FRONT of it (depth test "greater"). Increment-on-pass keeps each pixel to a
 *     single draw, so it can fade without overlaps doubling up.
 *
 * Grown boxes stay boxes, so corners are crisp and the line keeps a steady width. Needs a stencil buffer (WorldCanvas).
 */
const maskMaterial = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthTest: false,
  depthWrite: false,
  stencilWrite: true,
  stencilRef: 1,
  stencilFunc: THREE.AlwaysStencilFunc,
  stencilZPass: THREE.ReplaceStencilOp,
});
const outlineMaterial = new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color(0xffffff) }, uAlpha: { value: 0 }, uGrow: { value: 0.02 }, uBias: { value: OUTLINE_BIAS } },
  vertexShader: /* glsl */ `
    attribute vec3 aCenter;
    uniform float uGrow;
    uniform float uBias;
    void main() {
      vec3 p = position + sign(position - aCenter) * uGrow;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      mv.z += uBias; // pull it towards the camera: only real cover, not the ground at his feet, reveals it
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    uniform float uAlpha;
    void main() {
      gl_FragColor = vec4(uColor, uAlpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  side: THREE.DoubleSide,
  depthFunc: THREE.GreaterDepth,
  depthWrite: false,
  stencilWrite: true,
  stencilRef: 0,
  stencilFunc: THREE.EqualStencilFunc,
  stencilZPass: THREE.IncrementStencilOp,
});
/** Opaque pass: world (0) → stencil mask → his body. The outline is transparent: after the water (1) and glows (3). */
const MASK_ORDER = 10;
const BODY_ORDER = 11;
const OUTLINE_ORDER = 4;

/** Every box of a part as separate box geometry, each vertex tagged with its box's centre (for growing it). */
function hullGeometry(boxes: DecorBox[]) {
  const pos: number[] = [];
  const centre: number[] = [];
  for (const bx of boxes) {
    const g = new THREE.BoxGeometry(bx.s[0], bx.s[1], bx.s[2]).toNonIndexed();
    g.translate(bx.p[0], bx.p[1], bx.p[2]);
    const arr = g.getAttribute('position').array;
    for (let n = 0; n < arr.length; n += 3) {
      pos.push(arr[n], arr[n + 1], arr[n + 2]);
      centre.push(bx.p[0], bx.p[1], bx.p[2]);
    }
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aCenter', new THREE.Float32BufferAttribute(centre, 3));
  return geo;
}

const b = (p: Vec3, s: Vec3, c: number): DecorBox => ({ p, s, c });

/** Body parts, each authored around its own pivot (hips, shoulders, neck) so it can swing. */
function buildParts() {
  const leg = [b([0, -0.09, 0], [0.085, 0.18, 0.1], PANTS), b([0, -0.2, 0.01], [0.09, 0.04, 0.12], SHOES)];
  const arm = [b([0, -0.08, 0], [0.07, 0.16, 0.08], HOODIE), b([0, -0.185, 0], [0.065, 0.05, 0.075], SKIN)];
  const torso = [
    b([0, 0.33, 0], [0.2, 0.22, 0.12], HOODIE),
    b([0, 0.235, 0], [0.205, 0.03, 0.125], HOODIE_DARK), // hem
    b([0, 0.36, 0.061], [0.012, 0.1, 0.004], HOODIE_DARK), // zip
  ];
  const head = [
    b([0, 0.1, 0], [0.2, 0.2, 0.2], SKIN),
    b([0, 0.185, -0.005], [0.212, 0.05, 0.212], HAIR), // top
    b([0, 0.12, -0.085], [0.212, 0.14, 0.045], HAIR), // back
    b([0.098, 0.15, -0.02], [0.018, 0.08, 0.17], HAIR), // sides
    b([-0.098, 0.15, -0.02], [0.018, 0.08, 0.17], HAIR),
    b([0.03, 0.172, 0.095], [0.1, 0.035, 0.03], HAIR), // fringe
    b([0.045, 0.095, 0.101], [0.032, 0.04, 0.004], EYES),
    b([-0.045, 0.095, 0.101], [0.032, 0.04, 0.004], EYES),
  ];
  // The outline traces the solid volumes only (skin, hair, hoodie), not the paper-thin eyes or zip.
  const solid = (boxes: DecorBox[]) => boxes.filter((bx) => Math.min(...bx.s) > 0.01);
  return {
    leg: { body: boxesGeometry(leg)!, hull: hullGeometry(solid(leg)) },
    arm: { body: boxesGeometry(arm)!, hull: hullGeometry(solid(arm)) },
    torso: { body: boxesGeometry(torso)!, hull: hullGeometry(solid(torso)) },
    head: { body: boxesGeometry(head)!, hull: hullGeometry(solid(head)) },
  };
}

// ── Walk grid ────────────────────────────────────────────────────────────────────────────────────────────────

type Pt = [number, number];
type Pose = 'warm' | 'look' | 'wave';
type Action = { kind: 'walk'; pts: Pt[]; cum: number[] } | { kind: 'idle'; dur: number; pose: Pose; face: number };
interface Spot {
  cell: number;
  face: number;
}

const HALF = (N - 1) / 2;
const cellOf = (x: number, z: number) => {
  const i = Math.round(x / VOXEL + HALF);
  const j = Math.round(z / VOXEL + HALF);
  return i >= 0 && j >= 0 && i < N && j < N ? i + j * N : -1;
};
const centre = (cell: number): Pt => columnToLocal(cell % N, Math.floor(cell / N));
const yawTo = (from: Pt, to: Pt) => Math.atan2(to[0] - from[0], to[1] - from[1]);

const DIRS: Pt[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

interface Grid {
  /** 1 = the character can stand at this column's centre. */
  ok: Uint8Array;
  /** 1 = the straight step from column n towards DIRS[d] is clear (index n * 8 + d). */
  edge: Uint8Array;
  heights: Uint8Array;
  /** True when every sample along the polyline keeps the body clear of decorations. */
  clear: (pts: Pt[]) => boolean;
}

function walkGrid(data: ChunkData): Grid {
  const { heights } = data;
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N && data.mask[i + j * N] === 1;
  // Column test: a real surface, empty head room, and not on the very rim.
  const column = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (!inside(i, j) || !inside(i + 1, j) || !inside(i - 1, j) || !inside(i, j + 1) || !inside(i, j - 1)) continue;
      const h = heights[i + j * N];
      let clear = h > 0 && data.grid.kind(i, h - 1, j) !== CELL_EMPTY;
      for (let k = h; k < h + HEADROOM && clear; k++) clear = data.grid.kind(i, k, j) === CELL_EMPTY;
      column[i + j * N] = clear ? 1 : 0;
    }
  }
  // Decorations taller than a flower (and not flat like a door step) are obstacles, grown by the body radius.
  const obs: { x0: number; x1: number; z0: number; z1: number; bottom: number }[] = [];
  for (const bx of [...data.decor, ...data.glowDecor]) {
    if (Math.max(bx.s[0], bx.s[1], bx.s[2]) <= STEP_OVER || bx.s[1] <= FLAT) continue;
    const c = Math.abs(Math.cos(bx.rotY ?? 0));
    const s = Math.abs(Math.sin(bx.rotY ?? 0));
    const hx = (c * bx.s[0] + s * bx.s[2]) / 2 + BODY_R;
    const hz = (s * bx.s[0] + c * bx.s[2]) / 2 + BODY_R;
    obs.push({ x0: bx.p[0] - hx, x1: bx.p[0] + hx, z0: bx.p[2] - hz, z1: bx.p[2] + hz, bottom: bx.p[1] - bx.s[1] / 2 });
  }
  const free = (x: number, z: number) => {
    const n = cellOf(x, z);
    if (n < 0 || !column[n]) return false;
    // Eaves and canopies above head height do not block.
    const top = heights[n] * VOXEL + HEAD_CLEAR;
    return !obs.some((o) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && o.bottom < top);
  };
  const ok = new Uint8Array(N * N);
  for (let n = 0; n < N * N; n++) ok[n] = column[n] && free(...centre(n)) ? 1 : 0;
  const segClear = (a: Pt, b: Pt) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.06);
    for (let t = 1; t < steps; t++) if (!free(a[0] + ((b[0] - a[0]) * t) / steps, a[1] + ((b[1] - a[1]) * t) / steps)) return false;
    return true;
  };
  const edge = new Uint8Array(N * N * 8);
  for (let n = 0; n < N * N; n++) {
    if (!ok[n]) continue;
    const i = n % N;
    const j = (n - i) / N;
    DIRS.forEach(([di, dj], d) => {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= N || b >= N) return;
      const v = a + b * N;
      if (!ok[v] || Math.abs(heights[v] - heights[n]) > 1) return;
      // Diagonals only across a clear corner of equal-ish ground.
      if (di && dj && (!column[a + j * N] || !column[i + b * N])) return;
      if (segClear(centre(n), centre(v))) edge[n * 8 + d] = 1;
    });
  }
  const clear = (pts: Pt[]) => pts.every((p, n) => n === 0 || segClear(pts[n - 1], p));
  return { ok, edge, heights, clear };
}

/** Shortest routes from `from` on the walk grid (8-neighbour, tiny Dijkstra over 196 columns). */
function routesFrom(g: Grid, from: number) {
  const dist = new Float32Array(N * N).fill(Infinity);
  const prev = new Int32Array(N * N).fill(-1);
  const done = new Uint8Array(N * N);
  dist[from] = 0;
  for (;;) {
    let u = -1;
    for (let n = 0; n < N * N; n++) if (!done[n] && dist[n] < Infinity && (u < 0 || dist[n] < dist[u])) u = n;
    if (u < 0) break;
    done[u] = 1;
    DIRS.forEach(([di, dj], d) => {
      if (!g.edge[u * 8 + d]) return;
      const v = u + di + dj * N;
      const nd = dist[u] + (di && dj ? Math.SQRT2 : 1);
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
      }
    });
  }
  return {
    reachable: (to: number) => dist[to] < Infinity,
    path: (to: number): Pt[] => {
      const cells: number[] = [];
      for (let n = to; n !== -1; n = prev[n]) cells.push(n);
      return cells.reverse().map(centre);
    },
  };
}

/** One pass of corner cutting: the walk rounds its turns (kept only where it stays clear, see `Routine.route`). */
function chaikin(pts: Pt[]): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [pts[0]];
  for (let n = 1; n < pts.length - 1; n++) {
    const [a, c, d] = [pts[n - 1], pts[n], pts[n + 1]];
    out.push([c[0] + (a[0] - c[0]) * 0.25, c[1] + (a[1] - c[1]) * 0.25], [c[0] + (d[0] - c[0]) * 0.25, c[1] + (d[1] - c[1]) * 0.25]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function walk(pts: Pt[]): Action {
  const cum = [0];
  for (let n = 1; n < pts.length; n++) cum.push(cum[n - 1] + Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]));
  return { kind: 'walk', pts, cum };
}

/** Spots around the fire (to warm up at) and out on the island (to look around from), all mutually reachable. */
function findSpots(data: ChunkData, g: Grid, rng: Rng) {
  const { ok } = g;
  const fire: Pt = [data.anchor[0], data.anchor[2]];
  const fc = cellOf(fire[0], fire[1]);
  const fi = fc % N;
  const fj = Math.floor(fc / N);
  const ring: number[] = [];
  for (let j = fj - 2; j <= fj + 2; j++) {
    for (let i = fi - 2; i <= fi + 2; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N || Math.max(Math.abs(i - fi), Math.abs(j - fj)) !== 2) continue;
      if (ok[i + j * N]) ring.push(i + j * N);
    }
  }
  // Prefer the ring cells closest to the fire (edge midpoints over corners).
  ring.sort((a, b) => Math.hypot(...sub(centre(a), fire)) - Math.hypot(...sub(centre(b), fire)));
  const hubs: Spot[] = [];
  for (const cell of ring.slice(0, 4)) hubs.push({ cell, face: yawTo(centre(cell), fire) });
  if (hubs.length === 0) return null;
  const routes = routesFrom(g, hubs[0].cell);
  const keep = (s: Spot) => routes.reachable(s.cell);

  const outs: Spot[] = [];
  const taken = (cell: number) => outs.some((s) => Math.hypot(...sub(centre(s.cell), centre(cell))) < 1.6);
  // Bridge landings: a little inland from the deck end, looking out along the bridge.
  for (const l of data.landings) {
    for (let d = 1.0; d <= 2.0; d += 0.5) {
      const cell = cellOf(l.x - l.nx * d, l.z - l.nz * d);
      if (cell >= 0 && ok[cell] && routes.reachable(cell) && !taken(cell)) {
        outs.push({ cell, face: Math.atan2(l.nx, l.nz) });
        break;
      }
    }
  }
  // Lookouts: reachable open spots away from the fire, preferably near the rim, spread out, facing away from the fire.
  const cands: { cell: number; score: number }[] = [];
  for (let n = 0; n < N * N; n++) {
    if (!ok[n] || !routes.reachable(n) || Math.hypot(...sub(centre(n), fire)) < 1.6) continue;
    const i = n % N;
    const j = Math.floor(n / N);
    const nearEdge = [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([di, dj]) => {
      const a = i + di;
      const c = j + dj;
      return a < 0 || c < 0 || a >= N || c >= N || data.mask[a + c * N] === 0;
    });
    cands.push({ cell: n, score: (nearEdge ? 1 : 0) + rng() * 0.8 });
  }
  cands.sort((p, q) => q.score - p.score);
  for (const { cell } of cands) {
    if (outs.length >= data.landings.length + 2) break;
    if (taken(cell)) continue;
    outs.push({ cell, face: yawTo(fire, centre(cell)) });
  }
  return { hubs: hubs.filter(keep), outs, fire };
}

const sub = (a: Pt, c: Pt): Pt => [a[0] - c[0], a[1] - c[1]];

class Routine {
  private queue: Action[] = [];
  private hub: Spot;
  private lastOut = -1;
  private readonly cache = new Map<number, ReturnType<typeof routesFrom>>();

  constructor(
    private readonly rng: Rng,
    private readonly grid: Grid,
    private readonly hubs: Spot[],
    private readonly outs: Spot[],
  ) {
    this.hub = hubs[0];
    this.queue.push({ kind: 'idle', dur: 2 + rng() * 2, pose: 'warm', face: this.hub.face });
  }

  get start(): Spot {
    return this.hub;
  }

  next(): Action {
    if (this.queue.length === 0) this.plan();
    return this.queue.shift()!;
  }

  private route(a: number, c: number): Pt[] {
    let r = this.cache.get(a);
    if (!r) this.cache.set(a, (r = routesFrom(this.grid, a)));
    const raw = r.path(c);
    const smooth = chaikin(raw);
    return this.grid.clear(smooth) ? smooth : raw;
  }

  private plan() {
    const { rng } = this;
    if (this.outs.length === 0) {
      this.queue.push({ kind: 'idle', dur: 6, pose: 'warm', face: this.hub.face });
      return;
    }
    let pick = Math.floor(rng() * this.outs.length);
    if (pick === this.lastOut && this.outs.length > 1) pick = (pick + 1) % this.outs.length;
    this.lastOut = pick;
    const out = this.outs[pick];
    const back = this.hubs[Math.floor(rng() * this.hubs.length)];
    this.queue.push(walk(this.route(this.hub.cell, out.cell)));
    this.queue.push({ kind: 'idle', dur: 3.5 + rng() * 3, pose: rng() < 0.3 ? 'wave' : 'look', face: out.face });
    this.queue.push(walk(this.route(out.cell, back.cell)));
    this.queue.push({ kind: 'idle', dur: 4 + rng() * 3.5, pose: 'warm', face: back.face });
    this.hub = back;
  }
}

// ── Component ────────────────────────────────────────────────────────────────────────────────────────────────

const dampAngle = (a: number, c: number, lambda: number, dt: number) => {
  const d = Math.atan2(Math.sin(c - a), Math.cos(c - a));
  return a + d * (1 - Math.exp(-lambda * dt));
};

export function Resident({ data, seed }: { data: ChunkData; seed: string }) {
  const parts = useMemo(buildParts, []);
  useEffect(
    () => () =>
      Object.values(parts).forEach((g) => {
        g.body.dispose();
        g.hull.dispose();
      }),
    [parts],
  );
  useEffect(
    () => () => {
      if (residentPose.chunkId === seed) residentPose.ready = false;
    },
    [seed],
  );

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);

  const sim = useMemo(() => {
    const rng = mulberry32(hashString(seed) ^ 0x51ab7e);
    const grid = walkGrid(data);
    const spots = findSpots(data, grid, rng);
    if (!spots) return null;
    const routine = new Routine(rng, grid, spots.hubs, spots.outs);
    const start = centre(routine.start.cell);
    return {
      routine,
      action: routine.next(),
      t: 0,
      x: start[0],
      z: start[1],
      y: NaN,
      yaw: routine.start.face,
      stride: 0,
      w: { walk: 0, warm: 0, look: 0, wave: 0 },
    };
  }, [data, seed]);

  useFrame((state) => {
    const g = root.current;
    const s = sim;
    if (!s || !g || !body.current || !head.current || !armL.current || !armR.current || !legL.current || !legR.current) return;
    const ms = motionScale.current;
    const dt = sceneDt.current * ms;
    const time = sceneTime.current;
    const a = s.action;

    // 1. Advance the routine.
    let goalYaw = s.yaw;
    let walking = false;
    if (a.kind === 'walk') {
      s.t += WALK_SPEED * dt;
      const total = a.cum[a.cum.length - 1];
      const at = (d: number): Pt => {
        const dd = Math.min(total, Math.max(0, d));
        let n = 1;
        while (n < a.cum.length - 1 && a.cum[n] < dd) n++;
        if (a.pts.length < 2) return a.pts[0];
        const seg = a.cum[n] - a.cum[n - 1] || 1;
        const k = (dd - a.cum[n - 1]) / seg;
        return [a.pts[n - 1][0] + (a.pts[n][0] - a.pts[n - 1][0]) * k, a.pts[n - 1][1] + (a.pts[n][1] - a.pts[n - 1][1]) * k];
      };
      const p = at(s.t);
      const ahead = at(s.t + 0.18);
      // Where he will be over the next few seconds, so the camera can turn before he walks behind something.
      let count = 0;
      for (let n = 1; n <= FUTURE_SAMPLES && s.t < total; n++) {
        const q = at(s.t + n * FUTURE_STEP);
        const c = cellOf(q[0], q[1]);
        const f = residentPose.future;
        f[count * 3] = q[0];
        f[count * 3 + 1] = c >= 0 ? data.heights[c] * VOXEL : s.y;
        f[count * 3 + 2] = q[1];
        count++;
        if (s.t + n * FUTURE_STEP >= total) break;
      }
      residentPose.futureCount = count;
      s.x = p[0];
      s.z = p[1];
      if (Math.hypot(ahead[0] - p[0], ahead[1] - p[1]) > 1e-3) goalYaw = yawTo(p, ahead);
      walking = s.t < total;
      if (!walking) {
        s.action = s.routine.next();
        s.t = 0;
      }
    } else {
      residentPose.futureCount = 0;
      s.t += dt;
      goalYaw = a.face;
      if (s.t >= a.dur) {
        s.action = s.routine.next();
        s.t = 0;
      }
    }

    // 2. Smooth heading, terrain-following feet (a quick, soft step onto each new voxel height).
    s.yaw = dampAngle(s.yaw, goalYaw, walking ? 7 : 3.5, dt);
    const cell = cellOf(s.x, s.z);
    const ground = cell >= 0 ? data.heights[cell] * VOXEL : s.y;
    s.y = Number.isNaN(s.y) ? ground : THREE.MathUtils.damp(s.y, ground, 14, dt);
    g.position.set(s.x, s.y, s.z);
    g.rotation.y = s.yaw;

    // 3. Pose weights blend over ~0.3–0.5 s.
    const cur = s.action;
    const pose = cur.kind === 'idle' ? cur.pose : null;
    const w = s.w;
    w.walk = THREE.MathUtils.damp(w.walk, walking ? 1 : 0, 8, dt);
    w.warm = THREE.MathUtils.damp(w.warm, pose === 'warm' && s.t > 0.4 ? 1 : 0, 4, dt);
    w.look = THREE.MathUtils.damp(w.look, pose === 'look' || pose === 'wave' ? 1 : 0, 3, dt);
    w.wave = THREE.MathUtils.damp(w.wave, cur.kind === 'idle' && pose === 'wave' && s.t > 0.6 && s.t < cur.dur - 0.8 ? 1 : 0, 5, dt);

    // Published for the About Me follow camera.
    Object.assign(residentPose, { chunkId: seed, x: s.x, y: s.y, z: s.z, yaw: s.yaw, walk: w.walk, ready: true });

    // The see-through outline fades in only while the camera follows him; its width is fixed in screen pixels.
    const u = outlineMaterial.uniforms;
    const goal = useWorldStore.getState().selectedId === seed ? OUTLINE : 0;
    u.uAlpha.value = ms === 0 ? goal : THREE.MathUtils.damp(u.uAlpha.value, goal, 4, sceneDt.current);
    if (Math.abs(u.uAlpha.value - goal) < 0.005) u.uAlpha.value = goal;
    outlineMaterial.visible = u.uAlpha.value > 0;
    const zoom = Math.max(1, state.camera.zoom);
    u.uGrow.value = OUTLINE_PX / zoom;
    u.uBias.value = OUTLINE_BIAS + 4 / zoom;

    s.stride += dt * STRIDE * w.walk;
    const swing = Math.sin(s.stride) * w.walk;
    const warmWiggle = Math.sin(time * 3.1) * 0.08 * w.warm;
    const lookT = time * 0.55;

    legL.current.rotation.x = swing * 0.6;
    legR.current.rotation.x = -swing * 0.6;
    armL.current.rotation.x = -swing * 0.45 - 1.15 * w.warm + warmWiggle;
    armR.current.rotation.x = swing * 0.45 * (1 - w.wave) - 1.15 * w.warm - warmWiggle;
    armL.current.rotation.z = 0.06 + 0.12 * w.warm;
    // Right arm (−x side) lifts out and waves.
    armR.current.rotation.z = -0.06 - 0.12 * w.warm - w.wave * (2.55 + 0.32 * Math.sin(time * 7.5));
    body.current.position.y = Math.abs(Math.sin(s.stride)) * 0.016 * w.walk + Math.sin(time * 1.8) * 0.003 * ms;
    head.current.rotation.y = w.look * (0.7 * Math.sin(lookT) + 0.18 * Math.sin(lookT * 2.7)) + w.walk * 0.12 * Math.sin(time * 0.37);
    head.current.rotation.x = 0.22 * w.warm - 0.08 * w.look;
  });

  if (!sim) return null;

  const mesh = (part: { body: THREE.BufferGeometry; hull: THREE.BufferGeometry }) => (
    <>
      <mesh geometry={part.body} material={maskMaterial} renderOrder={MASK_ORDER} raycast={() => null} />
      <mesh geometry={part.hull} material={outlineMaterial} renderOrder={OUTLINE_ORDER} frustumCulled={false} raycast={() => null} />
      <mesh geometry={part.body} material={material} renderOrder={BODY_ORDER} castShadow raycast={() => null} />
    </>
  );

  return (
    <group ref={root}>
      <group ref={body}>
        <group ref={legL} position={[0.05, 0.22, 0]}>{mesh(parts.leg)}</group>
        <group ref={legR} position={[-0.05, 0.22, 0]}>{mesh(parts.leg)}</group>
        {mesh(parts.torso)}
        <group ref={armL} position={[0.137, 0.43, 0]}>{mesh(parts.arm)}</group>
        <group ref={armR} position={[-0.137, 0.43, 0]}>{mesh(parts.arm)}</group>
        <group ref={head} position={[0, 0.445, 0]}>{mesh(parts.head)}</group>
      </group>
    </group>
  );
}
