import { create } from 'zustand';
import { chunks } from '../data/loadChunks';

export type ListView = null | 'projects' | 'timeline';

/** The world opens here: low sun, long shadows, the first lamps already lit. */
export const GOLDEN_HOUR = 0.62;
/** From here on it counts as night. */
const DUSK = 0.83;

/** One Boo hides on every island. */
export const TOTAL_BOOS = chunks.filter((c) => !c.model).length;
const FOUND_KEY = 'reboo:found';
function remembered(): string[] {
  try {
    const ids: unknown = JSON.parse(window.localStorage.getItem(FOUND_KEY) ?? '[]');
    return Array.isArray(ids) ? chunks.filter((c) => !c.model && ids.includes(c.id)).map((c) => c.id) : [];
  } catch {
    return [];
  }
}
function remember(ids: string[]) {
  try {
    window.localStorage.setItem(FOUND_KEY, JSON.stringify(ids));
  } catch {
    /* storage unavailable – the ghosts will hide again next time */
  }
}

interface WorldState {
  /** Islands whose Boo has been found. */
  found: string[];
  findBoo: (id: string) => void;
  /** Let every Boo hide again. */
  scatterBoos: () => void;
  selectedId: string | null;
  hoveredId: string | null;
  /** Time of day, 0 (dawn) → 1 (night). See `components/scene/daylight.ts`. */
  time: number;
  setTime: (time: number) => void;
  /** Derived from `time`: after sunset. */
  isNight: boolean;
  listView: ListView;
  labels: boolean;
  toggleLabels: () => void;
  reset: number;
  resetCamera: () => void;
  sceneReady: boolean;
  setSceneReady: (ready: boolean) => void;
  select: (id: string | null) => void;
  hover: (id: string | null) => void;
  toggleNight: () => void;
  setNight: (night: boolean) => void;
  openList: (view: ListView) => void;
}

export const useWorldStore = create<WorldState>((set) => ({
  found: remembered(),
  findBoo: (id) =>
    set((s) => {
      if (s.found.includes(id)) return s;
      const found = [...s.found, id];
      remember(found);
      return { found };
    }),
  scatterBoos: () => {
    remember([]);
    set({ found: [] });
  },
  selectedId: null,
  hoveredId: null,
  time: GOLDEN_HOUR,
  setTime: (time) => set({ time, isNight: time >= DUSK }),
  isNight: false,
  listView: null,
  labels: true,
  toggleLabels: () => set(s => ({ labels: !s.labels })),
  reset: 0,
  resetCamera: () => set(s => ({ reset: s.reset + 1, hoveredId: null, selectedId: null, listView: null })),
  sceneReady: false,
  setSceneReady: (ready) => set({ sceneReady: ready }),
  select: (id) => set({ selectedId: id }),
  hover: (id) => set({ hoveredId: id }),
  toggleNight: () => set((s) => ({ isNight: !s.isNight, time: s.isNight ? GOLDEN_HOUR : 1 })),
  setNight: (night) => set({ isNight: night, time: night ? 1 : GOLDEN_HOUR }),
  openList: (view) => set({ listView: view }),
}));

/**
 * Module-level mutable 0..1 day→night factor (how far the lamps are up). `daylight.ts` writes it every frame;
 * emissive materials / point lights read it in their own useFrame, so
 * nothing re-renders per frame.
 */
export const nightFactor = { current: 0 };

// The scene projects each pin into this common layer without a React update per frame.
export const mapPins = new Map<string, HTMLButtonElement>();

/** The same idea for the ghosts: each hidden Boo steers its own button. */
export const booPins = new Map<string, { node: HTMLButtonElement; hoverSince: number }>();
