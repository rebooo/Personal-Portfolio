import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { formatDate, getLatestChunk } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { Postage } from './Postage';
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

/** One dismissible "Latest: …" toast, a moment after the arrival. Dismissal is remembered per chunk id. */
export function MilestoneToast() {
  const latest = getLatestChunk();
  const select = useWorldStore((s) => s.select);
  const [visible, setVisible] = useState(false);
  const chunkOpen = useWorldStore((s) => s.selectedId !== null || s.listView !== null);

  useEffect(() => {
    if (!latest || wasDismissed(latest.id)) return;
    const t = window.setTimeout(() => setVisible(true), 5200);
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
            <Postage name={latest.biome} />
            <span>
              <small>Latest news{latest.date && `, ${formatDate(latest.date)}`}</small>
              <strong>{latest.title}</strong>
            </span>
          </button>
          <button type="button" className="icon-button" onClick={dismiss} aria-label="Dismiss"><CloseIcon /></button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
