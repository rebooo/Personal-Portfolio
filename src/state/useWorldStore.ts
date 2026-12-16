import { create } from 'zustand';

export type ListView = null | 'projects' | 'timeline';

interface WorldState {
  selectedId: string | null;
  hoveredId: string | null;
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
  selectedId: null,
  hoveredId: null,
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
  toggleNight: () => set((s) => ({ isNight: !s.isNight })),
  setNight: (night) => set({ isNight: night }),
  openList: (view) => set({ listView: view }),
}));

/**
 * Module-level mutable 0..1 day→night factor. Lighting lerps it every frame;
 * emissive materials / point lights read it in their own useFrame, so
 * nothing re-renders per frame.
 */
export const nightFactor = { current: 0 };

// The scene projects each pin into this common layer without a React update per frame.
export const mapPins = new Map<string, HTMLButtonElement>();
