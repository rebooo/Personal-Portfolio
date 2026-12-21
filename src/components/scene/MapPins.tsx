import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mapPins, useWorldStore } from '../../state/useWorldStore';
import { allLayouts } from './layout';
import { chunkOffsets } from './motion';

/** Project the buttons in a single pass after the islands move. Resolve close pairs
 * in screen space, so a low view across two rows still leaves both pins usable. */
export function MapPins() {
  const pins = useMemo(() => allLayouts().map(layout => ({
    layout, point: new THREE.Vector3(), x: 0, y: 0, visible: false,
  })), []);

  useFrame(({ camera, size: { width, height } }) => {
    const store = useWorldStore.getState();
    if (store.selectedId || store.listView) return;
    const narrow = width < 768;
    const short = height <= 570 && width > height;
    const compact = narrow || short || camera.zoom < 18;
    const pad = compact ? 22 : 66;
    const top = short ? 90 : narrow ? 152 : 122;
    for (const pin of pins) {
      const { layout: l, point } = pin;
      const offset = chunkOffsets.get(l.chunk.id);
      point.set(l.cx, (l.chunk.model ? l.elevation + 3 : l.topY + 0.15) + (offset?.y ?? 0), l.cz).project(camera);
      const x = (1 + point.x) * width / 2;
      const y = (1 - point.y) * height / 2 - (narrow ? 12 : 20);
      pin.visible = !!offset?.ready && x > 0 && x < width && y > 0 && y < height;
      pin.x = THREE.MathUtils.clamp(x, pad, width - pad);
      pin.y = Math.max(y, top);
    }
    pins.sort((a, b) => a.y - b.y);
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const node = mapPins.get(p.layout.chunk.id);
      if (!node) continue;
      node.style.visibility = p.visible ? 'visible' : 'hidden';
      if (!p.visible) continue;
      node.classList.toggle('compact', compact);
      for (let j = 0; j < i; j++) {
        const other = pins[j];
        if (other.visible && Math.abs(p.x - other.x) < (compact ? 39 : 132)) {
          p.y = Math.max(p.y, other.y + (short ? 37 : 45));
        }
      }
      const transform = `translate3d(${Math.round(p.x)}px,${Math.round(p.y)}px,0) translate(-50%, -100%)`;
      if (node.style.transform !== transform) node.style.transform = transform;
    }
  });
  return null;
}
