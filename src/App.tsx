import { Suspense, lazy, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ChunkDrawer } from './components/ui/ChunkDrawer';
import { ControlsHint } from './components/ui/ControlsHint';
import { ListViewModal } from './components/ui/ListViewModal';
import { LoadingOverlay } from './components/ui/LoadingOverlay';
import { MilestoneToast } from './components/ui/MilestoneToast';
import { Stamp } from './components/ui/Stamp';
import { TopHud } from './components/ui/TopHud';
import { useWorldStore } from './state/useWorldStore';

// The 3D world is a separate chunk so the HUD/UI shell paints first.
const WorldCanvas = lazy(() => import('./components/scene/WorldCanvas'));

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function NoWebGLNote() {
  const openList = useWorldStore(s => s.openList);
  const selected = useWorldStore(s => !!s.selectedId);
  const night = useWorldStore(s => s.isNight);
  return (
    <div className="paper-sky" data-night={night}>
      {!selected && <div className="directory">
        <Stamp name="compass" />
        <p>3D isn’t available on this device. You can still explore every island through the timeline.</p>
        <button type="button" onClick={() => openList('timeline')}>Explore the timeline</button>
      </div>}
    </div>
  );
}

export default function App() {
  const [webgl, setWebgl] = useState(hasWebGL);
  const sceneReady = useWorldStore((s) => s.sceneReady);
  const openList = useWorldStore((s) => s.openList);

  useEffect(() => {
    if (!webgl) openList('projects');
  }, [webgl, openList]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="fixed inset-0 overflow-hidden bg-[#243853]">
        {webgl ? (
          <ErrorBoundary fallback={<NoWebGLNote />} onError={() => setWebgl(false)}>
            <div className="absolute inset-0">
              <Suspense fallback={null}>
                <WorldCanvas />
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
      </div>
    </MotionConfig>
  );
}
