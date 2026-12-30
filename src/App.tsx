import { Suspense, lazy, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { classifyGraphics, type Graphics } from './components/scene/graphics';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BooLayer } from './components/ui/BooLayer';
import { ChunkDrawer } from './components/ui/ChunkDrawer';
import { ControlsHint } from './components/ui/ControlsHint';
import { ListViewModal } from './components/ui/ListViewModal';
import { dismissArrival, shellReady } from './components/ui/arrival';
import { MilestoneToast } from './components/ui/MilestoneToast';
import { Stamp } from './components/ui/Stamp';
import { hourOf } from './components/ui/SunDial';
import { TopHud } from './components/ui/TopHud';
import { useWorldStore } from './state/useWorldStore';

// Three requires WebGL 2. Reuse this capability check to avoid expensive first frames on software GL.
function detectGraphics(): Graphics | null {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return null;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return classifyGraphics(renderer);
  } catch {
    return null;
  }
}

const graphics = detectGraphics();
// Keep the portfolio usable even if the separate 3D bundle never arrives. It starts loading before the page mounts.
const world = graphics && import('./components/scene/prebuild').then(m => m.loadWorld(graphics));
world?.catch(() => {}); // The error boundary reports it once the map renders.
const WorldCanvas = lazy(() => world!);

/** The boards and the paper take their ink from the sky. */
function HourInk() {
  const hour = useWorldStore((s) => hourOf(s.time));
  useEffect(() => {
    document.documentElement.dataset.hour = hour;
  }, [hour]);
  return null;
}

function MapFallback({ pending = false }: { pending?: boolean }) {
  const openList = useWorldStore(s => s.openList);
  const selected = useWorldStore(s => !!s.selectedId);
  return (
    <div className="paper-sky">
      {!selected && <div className="directory">
        <Stamp name="compass" />
        <p>{pending ? 'The map is still loading.' : '3D isn’t available right now.'} You can still explore every island through the timeline.</p>
        <button type="button" onClick={() => openList('timeline')}>Explore the timeline</button>
      </div>}
    </div>
  );
}

export default function App() {
  const [webgl, setWebgl] = useState(graphics);
  const [slow, setSlow] = useState(false);
  const sceneReady = useWorldStore((s) => s.sceneReady);
  const openList = useWorldStore((s) => s.openList);
  const fallback = !webgl || (slow && !sceneReady);
  const loading = !fallback && !sceneReady;

  useEffect(shellReady, []);
  useEffect(() => {
    if (!loading) return dismissArrival(sceneReady);

    // A suspended import or canvas may never produce a frame. Keep the map mounted
    // so a late response can still restore it without closing the visitor's list.
    let timer: number;
    function arm() {
      clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => setSlow(true), 6000);
    }
    arm();
    document.addEventListener('visibilitychange', arm);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', arm);
    };
  }, [loading]);

  useEffect(() => {
    const { selectedId, listView } = useWorldStore.getState();
    if (fallback && !selectedId && !listView) openList('projects');
  }, [fallback, openList]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="fixed inset-0 overflow-hidden bg-[#7d83c9]" inert={loading}>
        {webgl && (
          <ErrorBoundary fallback={null} onError={() => setWebgl(null)}>
            <div className="absolute inset-0">
              <Suspense fallback={null}>
                <WorldCanvas graphics={webgl} />
              </Suspense>
            </div>
          </ErrorBoundary>
        )}
        {fallback && <MapFallback pending={!!webgl} />}

        <HourInk />
        <TopHud />
        <ChunkDrawer />
        <ListViewModal />
        <MilestoneToast />
        {webgl && sceneReady && <ControlsHint />}
        {webgl && sceneReady && <BooLayer />}
      </div>
    </MotionConfig>
  );
}
