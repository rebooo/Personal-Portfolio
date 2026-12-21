import { useEffect, useState } from 'react';
import { chunks } from '../../data/loadChunks';
import { mapPins, useWorldStore } from '../../state/useWorldStore';
import { BooLog } from './BooLayer';
import { Stamp } from './Stamp';

// CameraRig consumes these commands. The UI shell stays independent of WebGL.
const zoomMap = (factor: number) => window.dispatchEvent(new CustomEvent('map-zoom', { detail: factor }));

const names: Record<string, string> = {
  spawn: 'About me', workshop: 'Projects', library: 'Experience',
  beacon: 'Contact', summit: 'Summit', 'beyond-work': 'Side quests',
};

export function ControlsHint() {
  const hidden = useWorldStore(s => !!(s.selectedId || s.listView));
  const labels = useWorldStore(s => s.labels);
  const toggle = useWorldStore(s => s.toggleLabels);
  const reset = useWorldStore(s => s.resetCamera);
  const select = useWorldStore(s => s.select);
  const hover = useWorldStore(s => s.hover);
  const hovered = useWorldStore(s => s.hoveredId);

  // Once someone has turned or zoomed the map they no longer need telling how.
  const [steered, setSteered] = useState(false);
  useEffect(() => {
    const done = () => setSteered(true);
    window.addEventListener('map-steered', done);
    return () => window.removeEventListener('map-steered', done);
  }, []);

  return <>
    <nav aria-label="Islands" className="island-pins" hidden={hidden}>
      {chunks.map(c => (
        <button key={c.id} ref={node => { if (node) mapPins.set(c.id, node); else mapPins.delete(c.id); }}
          aria-label={names[c.id] ?? c.title}
          data-active={c.id === hovered}
          data-hidden={!labels && c.id !== hovered}
          onMouseEnter={() => hover(c.id)} onMouseLeave={() => hover(null)}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) hover(c.id); }} onBlur={() => hover(null)}
          onClick={() => { hover(null); select(c.id); }}>
          <Stamp name={c.biome} /><span>{names[c.id] ?? c.title}</span>
        </button>
      ))}
    </nav>
    {!hidden && <>
      <div className="map-help" data-done={steered}>
        <span>Drag to turn</span><span>Right-drag to pan</span><span>Scroll to zoom</span>
      </div>
      <div className="map-corner"><BooLog />
      <div className="map-tools" role="group" aria-label="Map controls">
        <button type="button" aria-label="Island labels" title="Island labels" aria-pressed={labels}
          onClick={() => { hover(null); toggle(); }}>
          <svg viewBox="0 0 24 24"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
        </button>
        <button type="button" title="Reset view" aria-label="Reset view" onClick={reset}>
          <svg viewBox="0 0 24 24"><path d="M3 9V3m0 0h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoomMap(0.8)}>
          <svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>
        </button>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoomMap(1.25)}>
          <svg viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></svg>
        </button>
      </div></div>
    </>}
  </>;
}
