import { Suspense, lazy, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ChunkDrawer } from './components/ui/ChunkDrawer';
import { ControlsHint } from './components/ui/ControlsHint';
import { ListViewModal } from './components/ui/ListViewModal';
import { LoadingOverlay } from './components/ui/LoadingOverlay';
import { MilestoneToast } from './components/ui/MilestoneToast';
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
  return (
    <div className="absolute inset-0 flex items-end justify-center p-6 pb-10">
      <p className="max-w-md rounded-2xl border border-white/10 bg-slate-950/75 px-4 py-3 text-center text-sm text-slate-100 backdrop-blur-xl">
        3D isn’t available on this device (WebGL is disabled or unsupported), so here’s the list view instead.
      </p>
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
      <div className="fixed inset-0 overflow-hidden bg-[#2f5f66]">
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
        <ControlsHint />
      </div>
    </MotionConfig>
  );
}
