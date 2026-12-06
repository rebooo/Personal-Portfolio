import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { formatDate, getLatestChunk } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { CloseIcon } from './icons';

const keyFor = (id: string) => `portfolio:toast-dismissed:${id}`;

function wasDismissed(id: string): boolean {
  try {
    return window.localStorage.getItem(keyFor(id)) === '1';
  } catch {
    return false;
  }
}

function remember(id: string) {
  try {
    window.localStorage.setItem(keyFor(id), '1');
  } catch {
    /* storage unavailable – toast may reappear next visit */
  }
}

/** One dismissible "Latest: …" toast, ~1.2s after load. Dismissal is remembered per chunk id. */
export function MilestoneToast() {
  const latest = getLatestChunk();
  const select = useWorldStore((s) => s.select);
  const [visible, setVisible] = useState(false);
  const chunkOpen = useWorldStore((s) => s.selectedId !== null);

  useEffect(() => {
    if (!latest || wasDismissed(latest.id)) return;
    const t = window.setTimeout(() => setVisible(true), 1200);
    return () => window.clearTimeout(t);
  }, [latest]);

  if (!latest) return null;

  const dismiss = () => {
    remember(latest.id);
    setVisible(false);
  };

  return (
    <AnimatePresence>
      {visible && !chunkOpen && (
        <motion.div
          role="status"
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -24 }}
          transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          className="fixed bottom-4 left-4 right-4 z-30 flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/80 p-4 text-slate-50 shadow-2xl backdrop-blur-xl sm:right-auto sm:max-w-sm"
        >
          <div className="min-w-0 flex-1">
            <div className="font-pixel text-[10px] uppercase tracking-wider text-orange-300">
              Latest{latest.date ? ` · ${formatDate(latest.date)}` : ''}
            </div>
            <div className="mt-1 text-base font-bold leading-snug">{latest.title}</div>
            <button
              type="button"
              onClick={() => {
                dismiss();
                select(latest.id);
              }}
              className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-amber-300 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-200"
            >
              Take me there
            </button>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss"
            className="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-200 transition-colors hover:bg-white/10"
          >
            <CloseIcon />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
