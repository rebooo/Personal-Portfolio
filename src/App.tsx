import { Suspense, lazy, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import type { Graphics } from './components/scene/quality';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BooLayer } from './components/ui/BooLayer';
import { ChunkDrawer } from './components/ui/ChunkDrawer';
import { ControlsHint } from './components/ui/ControlsHint';
import { ListViewModal } from './components/ui/ListViewModal';
import { LoadingOverlay } from './components/ui/LoadingOverlay';
import { MilestoneToast } from './components/ui/MilestoneToast';
import { Stamp } from './components/ui/Stamp';
import { hourOf } from './components/ui/SunDial';
import { TopHud } from './components/ui/TopHud';
import { useWorldStore } from './state/useWorldStore';

// The 3D world is a separate chunk so the HUD/UI shell paints first.
const WorldCanvas = lazy(() => import('./components/scene/WorldCanvas'));

// Three requires WebGL 2. Reuse this capability check to avoid expensive first frames on software GL.
function detectGraphics(): Graphics | null {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return null;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/swiftshader|llvmpipe|software rasterizer|microsoft basic render/i.test(renderer)) return 'software';
    if (/intel.*(?:uhd|iris|hd graphics)|radeon\(tm\) graphics/i.test(renderer)) return 'integrated';
    return 'default';
  } catch {
    return null;
  }
}

function NoWebGLNote() {
  const openList = useWorldStore(s => s.openList);
  const selected = useWorldStore(s => !!s.selectedId);
  return (
    <div className="paper-sky">
      {!selected && <div className="directory">
        <Stamp name="compass" />
        <p>3D isn’t available on this device. You can still explore every island through the timeline.</p>
        <button type="button" onClick={() => openList('timeline')}>Explore the timeline</button>
      </div>}
    </div>
  );
}

export default function App() {
  const [webgl, setWebgl] = useState(detectGraphics);
  const sceneReady = useWorldStore((s) => s.sceneReady);
  const openList = useWorldStore((s) => s.openList);

  // The boards and the paper take their ink from the sky.
  const hour = useWorldStore((s) => hourOf(s.time));
  useEffect(() => {
    document.documentElement.dataset.hour = hour;
  }, [hour]);

  useEffect(() => {
    if (!webgl) openList('projects');
  }, [webgl, openList]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="fixed inset-0 overflow-hidden bg-[#7d83c9]">
        {webgl ? (
          <ErrorBoundary fallback={<NoWebGLNote />} onError={() => setWebgl(null)}>
            <div className="absolute inset-0">
              <Suspense fallback={null}>
                <WorldCanvas graphics={webgl} />
              </Suspense>
            </div>
          </ErrorBoundary>
        ) : (
          <NoWebGLNote />
        )}

        <AnimatePresence>{webgl && !sceneReady && <LoadingOverlay key="loader" />}</AnimatePresence>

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
