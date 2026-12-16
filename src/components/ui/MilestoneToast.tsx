import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { formatDate, getLatestChunk } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { Stamp } from './Stamp';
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
  const chunkOpen = useWorldStore((s) => s.selectedId !== null || s.listView !== null);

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
          className="dispatch"
        >
          <button type="button" className="dispatch-link" onClick={() => { dismiss(); select(latest.id); }}>
            <span className="postage"><Stamp name={latest.biome} /></span>
            <span>
              <span className="postmark">Latest {latest.date && `· ${formatDate(latest.date)}`}</span>
              <strong>{latest.title} <span aria-hidden>↗</span></strong>
            </span>
          </button>
          <button type="button" onClick={dismiss} aria-label="Dismiss"><CloseIcon /></button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
