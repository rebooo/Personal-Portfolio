import * as THREE from 'three';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';

/**
 * One clock lights the whole world. `useWorldStore().time` runs 0 → 1 (dawn → day → golden hour → sunset → night) and
 * `daylight` holds the blended palette of the current moment: where the sun or moon stands, what it does to stone and
 * grass (sun + sky + bounce), and the inks used by the painted sky and the cloud sea. Everything reads the same record,
 * so a shadow, a cloud edge and the horizon always agree. Mutated once per frame by `Lighting`; never re-renders React.
 */
interface Key {
  t: number;
  /** Compass bearing of the light (0° = +z, 90° = +x) and its height above the horizon, in degrees. */
  az: number;
  el: number;
  sun: string;
  sunI: number;
  /** Sky fill from above and the bounce off the clouds below. */
  sky: string;
  ground: string;
  fill: number;
  /** Painted sky, top to bottom. */
  zenith: string;
  mid: string;
  low: string;
  horizon: string;
  disc: string;
  glow: string;
  /** Cloud inks: sunlit, shaded, hollow. */
  lit: string;
  shade: string;
  deep: string;
  /** Visibility of the sun / moon disc, stars, and how far the lamps are up. */
  orb: number;
  stars: number;
  night: number;
}

const KEYS: Key[] = [
  { t: 0, az: -38, el: 24, sun: '#ffc3a0', sunI: 2.7, sky: '#b4c4ff', ground: '#e0a3b5', fill: 1.75,
    zenith: '#4f74bd', mid: '#9fb0e4', low: '#f0bcc8', horizon: '#ffdcb4', disc: '#fff1d2', glow: '#ff9d7c',
    lit: '#ffe4d8', shade: '#b7a6da', deep: '#8a88c8', orb: 1, stars: 0.12, night: 0.12 },
  { t: 0.33, az: 48, el: 52, sun: '#fff0d2', sunI: 2.75, sky: '#bfdfff', ground: '#c6c3ea', fill: 1.95,
    zenith: '#2c80cc', mid: '#5fb8e6', low: '#b4e4ee', horizon: '#fdf2d4', disc: '#fffbe2', glow: '#ffe9ad',
    lit: '#ffffff', shade: '#93c4ea', deep: '#5e9bd8', orb: 1, stars: 0, night: 0 },
  { t: 0.62, az: 80, el: 27, sun: '#ffc083', sunI: 4.1, sky: '#b9bcfa', ground: '#d592a8', fill: 1.85,
    zenith: '#2f569f', mid: '#7d83c9', low: '#f0a094', horizon: '#ffd592', disc: '#fff3c4', glow: '#ff9a52',
    lit: '#ffdcae', shade: '#c08fbd', deep: '#8570b4', orb: 1, stars: 0.05, night: 0.26 },
  { t: 0.77, az: 92, el: 10, sun: '#ff7b47', sunI: 2.9, sky: '#8487dc', ground: '#b0607f', fill: 1.42,
    zenith: '#212f70', mid: '#584a99', low: '#d5607f', horizon: '#ffa264', disc: '#ffd9a0', glow: '#ff5f47',
    lit: '#f79f86', shade: '#8659a3', deep: '#54418a', orb: 1, stars: 0.3, night: 0.62 },
  { t: 0.86, az: 98, el: 5, sun: '#ff6a50', sunI: 0, sky: '#6f84dc', ground: '#5f4d92', fill: 1.4,
    zenith: '#111b4b', mid: '#2a397d', low: '#67549a', horizon: '#bd7590', disc: '#ffb48a', glow: '#8a4c86',
    lit: '#8e84c6', shade: '#4c4b90', deep: '#333872', orb: 0, stars: 0.7, night: 0.9 },
  { t: 0.861, az: -48, el: 30, sun: '#a9c3ff', sunI: 0, sky: '#6f84dc', ground: '#5f4d92', fill: 1.4,
    zenith: '#111b4b', mid: '#2a397d', low: '#67549a', horizon: '#bd7590', disc: '#e9f1ff', glow: '#4a63b8',
    lit: '#8e84c6', shade: '#4c4b90', deep: '#333872', orb: 0, stars: 0.7, night: 0.9 },
  { t: 1, az: -48, el: 43, sun: '#a9c4ff', sunI: 1.9, sky: '#6482e2', ground: '#544f9e', fill: 1.3,
    zenith: '#060b25', mid: '#121e4d', low: '#2c3a78', horizon: '#5a5fa2', disc: '#eaf2ff', glow: '#4a68c4',
    lit: '#7c8dca', shade: '#36417f', deep: '#222b5e', orb: 1, stars: 1, night: 1 },
];

const COLORS = ['sun', 'sky', 'ground', 'zenith', 'mid', 'low', 'horizon', 'disc', 'glow', 'lit', 'shade', 'deep'] as const;
const NUMBERS = ['az', 'el', 'sunI', 'fill', 'orb', 'stars', 'night'] as const;
type ColorKey = (typeof COLORS)[number];
type NumberKey = (typeof NUMBERS)[number];

const table = KEYS.map((k) => ({
  ...k,
  colors: Object.fromEntries(COLORS.map((c) => [c, new THREE.Color(k[c])])) as Record<ColorKey, THREE.Color>,
}));

export const daylight = {
  time: useWorldStore.getState().time,
  /** 0 = sun, 1 = moon. */
  moon: 0,
  /** Unit vector from the world towards the light. */
  dir: new THREE.Vector3(0, 1, 0),
  ...(Object.fromEntries(NUMBERS.map((n) => [n, 0])) as Record<NumberKey, number>),
  ...(Object.fromEntries(COLORS.map((c) => [c, new THREE.Color()])) as Record<ColorKey, THREE.Color>),
};

const RAD = Math.PI / 180;
/** One live query for the frame loops: asking `matchMedia` every frame allocates a new list each time. */
export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function blend(time: number) {
  let n = 1;
  while (n < table.length - 1 && table[n].t < time) n++;
  const a = table[n - 1];
  const b = table[n];
  const k = THREE.MathUtils.clamp((time - a.t) / (b.t - a.t), 0, 1);
  for (const c of COLORS) daylight[c].copy(a.colors[c]).lerp(b.colors[c], k);
  for (const c of NUMBERS) daylight[c] = THREE.MathUtils.lerp(a[c], b[c], k);
  daylight.time = time;
  daylight.moon = time > 0.8605 ? 1 : 0;
  const az = daylight.az * RAD;
  const el = daylight.el * RAD;
  daylight.dir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  nightFactor.current = daylight.night;
}
blend(daylight.time);

/** Ease the clock towards the chosen time: a tap on the dial sweeps the sun across, a drag follows the finger. */
export function advanceDaylight(dt: number) {
  const goal = useWorldStore.getState().time;
  if (goal === daylight.time) return;
  const gap = goal - daylight.time;
  if (reducedMotion.matches || Math.abs(gap) < 0.0008) {
    blend(goal);
    return;
  }
  const cap = 0.62 * dt;
  blend(daylight.time + THREE.MathUtils.clamp(gap * (1 - Math.exp(-3.4 * dt)), -cap, cap));
}
