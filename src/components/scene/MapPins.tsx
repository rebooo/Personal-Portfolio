import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mapPins, useWorldStore } from '../../state/useWorldStore';
import { allLayouts } from './layout';
import { chunkOffsets, sceneDt } from './motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';

/** Easing (1/s) of the nudge that keeps close pins apart: 90 % there after ≈ 130 ms. */
const NUDGE_LAMBDA = 18;
/** Slack (px, and zoom for the compact switch) before a choice is undone, so nothing flickers at a threshold. */
const ORDER_SLACK = 6;
const OVERLAP_SLACK = 8;
const COMPACT_ZOOM = 18;
const ZOOM_SLACK = 0.6;

/** Project the buttons in a single pass after the islands move. Resolve close pairs
 * in screen space, so a low view across two rows still leaves both pins usable.
 * Pins stay glued to their islands; only the nudge between them is eased. */
export function MapPins() {
  const reduced = useReducedMotion();
  const pins = useMemo(() => allLayouts().map((layout, index) => ({
    layout, index, point: new THREE.Vector3(), x: 0, y: 0, goal: 0, nudge: 0, visible: false, placed: false,
    node: null as HTMLButtonElement | null, lastX: NaN, lastY: NaN, compact: false,
  })), []);
  /** Which pairs overlap sideways, by the two pins' indices. */
  const touching = useMemo(() => new Uint8Array(pins.length * pins.length), [pins]);
  const state = useRef({ fresh: true, far: false, pad: 0 });

  useFrame(({ camera, size: { width, height } }) => {
    const store = useWorldStore.getState();
    const st = state.current;
    if (store.selectedId || store.listView) {
      st.fresh = true;
      return;
    }
    const { fresh } = st;
    st.fresh = false;
    const ease = fresh || reduced ? 1 : 1 - Math.exp(-NUDGE_LAMBDA * sceneDt.current);
    const dpr = window.devicePixelRatio;
    const narrow = width < 768;
    const short = height <= 570 && width > height;
    st.far = camera.zoom < COMPACT_ZOOM + (st.far && !fresh ? ZOOM_SLACK : 0);
    const compact = narrow || short || st.far;
    st.pad += ((compact ? 22 : 66) - st.pad) * ease;
    const top = short ? 90 : narrow ? 152 : 122;
    for (const pin of pins) {
      const { layout: l, point } = pin;
      const offset = chunkOffsets.get(l.chunk.id);
      point.set(l.cx, (l.chunk.model ? l.elevation + 3 : l.topY + 0.15) + (offset?.y ?? 0), l.cz).project(camera);
      const x = (1 + point.x) * width / 2;
      const y = (1 - point.y) * height / 2 - (narrow ? 12 : 20);
      pin.visible = !!offset?.ready && x > 0 && x < width && y > 0 && y < height;
      pin.x = THREE.MathUtils.clamp(x, st.pad, width - st.pad);
      pin.y = Math.max(y, top);
    }
    // Top to bottom, starting from the last order: neighbours swap only once clearly out of place.
    const slack = fresh ? 0 : ORDER_SLACK;
    for (let i = 1; i < pins.length; i++) {
      const p = pins[i];
      let j = i;
      for (; j > 0 && pins[j - 1].y > p.y + slack; j--) pins[j] = pins[j - 1];
      pins[j] = p;
    }
    const reach = compact ? 39 : 132;
    const gap = short ? 37 : 45;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const node = mapPins.get(p.layout.chunk.id);
      if (!node) continue;
      const visibility = p.visible ? 'visible' : 'hidden';
      if (node.style.visibility !== visibility) node.style.visibility = visibility;
      if (!p.visible) {
        p.placed = false;
        continue;
      }
      if (p.node !== node || p.compact !== compact) {
        node.classList.toggle('compact', compact);
        p.compact = compact;
      }
      p.goal = p.y;
      for (let j = 0; j < i; j++) {
        const other = pins[j];
        if (!other.visible) continue;
        const pair = Math.min(p.index, other.index) * pins.length + Math.max(p.index, other.index);
        const close = Math.abs(p.x - other.x) < reach + (touching[pair] && !fresh ? OVERLAP_SLACK : 0);
        touching[pair] = close ? 1 : 0;
        if (close) p.goal = Math.max(p.goal, other.goal + gap);
      }
      p.nudge += (p.goal - p.y - p.nudge) * (p.placed ? ease : 1);
      p.placed = true;
      const x = Math.round(p.x * dpr) / dpr;
      const y = Math.round((p.y + p.nudge) * dpr) / dpr;
      if (p.node !== node || p.lastX !== x || p.lastY !== y) {
        node.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%, -100%)`;
        p.lastX = x;
        p.lastY = y;
        p.node = node;
      }
    }
  });
  return null;
}
