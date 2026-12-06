import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useWorldStore } from '../../state/useWorldStore';

/** Desktop-only hint that fades after the first interaction. */
export function ControlsHint() {
  const [seen, setSeen] = useState(false);
  const selected = useWorldStore((s) => s.selectedId !== null);

  useEffect(() => {
    const done = () => setSeen(true);
    const opts = { once: true, passive: true } as const;
    window.addEventListener('pointerdown', done, opts);
    window.addEventListener('wheel', done, opts);
    window.addEventListener('keydown', done, opts);
    return () => {
      window.removeEventListener('pointerdown', done);
      window.removeEventListener('wheel', done);
      window.removeEventListener('keydown', done);
    };
  }, []);

  return (
    <AnimatePresence>
      {!seen && !selected && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
          className="pointer-events-none fixed bottom-4 right-4 z-20 hidden rounded-xl bg-slate-950/60 px-3 py-2 text-xs font-medium text-slate-100 backdrop-blur-md md:block"
        >
          Drag to rotate · Right-drag to pan · Scroll to zoom · Click a chunk
        </motion.p>
      )}
    </AnimatePresence>
  );
}
