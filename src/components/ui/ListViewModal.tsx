import { useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { chunks, dateKey, formatDate } from '../../data/loadChunks';
import { useDialog } from '../../hooks/useDialog';
import { useWorldStore } from '../../state/useWorldStore';
import type { Chunk } from '../../types/chunk';
import { CategoryBadge } from './CategoryBadge';
import { Postage } from './Postage';
import { Stamp } from './Stamp';
import { CloseIcon } from './icons';

const byDateDesc = (a: Chunk, b: Chunk) => {
  // Plain comparison: these are ISO dates, and `localeCompare` would wake Intl on first open.
  if (a.date && b.date) {
    const x = dateKey(a.date), y = dateKey(b.date);
    return x < y ? 1 : x > y ? -1 : 0;
  }
  if (a.date) return -1;
  if (b.date) return 1;
  return 0;
};

function ProjectsList({ onOpen }: { onOpen: (id: string) => void }) {
  const items = useMemo(
    () =>
      chunks.filter((c) => c.category === 'project' || c.category === 'experience' || c.category === 'milestone').sort(byDateDesc),
    [],
  );
  if (items.length === 0) return <p>No projects yet.</p>;
  return (
    <ul className="parcels">
      {items.map((c) => (
        <li key={c.id}>
          <Postage name={c.biome} date={c.date} />
          <div>
            <CategoryBadge category={c.category} date={c.date} />
            <h3>{c.title}</h3>
            <p>{c.summary}</p>
            {c.tags.length > 0 && <ul className="tags">{c.tags.map((t) => <li key={t}>{t}</li>)}</ul>}
          </div>
          <button type="button" onClick={() => onOpen(c.id)} aria-label={`Visit ${c.title}`}>Visit island</button>
        </li>
      ))}
    </ul>
  );
}

function Stop({ c, onOpen }: { c: Chunk; onOpen: (id: string) => void }) {
  return (
    <li>
      <span className="stop" aria-hidden="true"><Stamp name={c.biome} /></span>
      <button type="button" onClick={() => onOpen(c.id)}>
        <span className="when">{c.date ? formatDate(c.date) : 'Always here'}</span>
        <strong>{c.title}</strong>
        <span className="what">{c.summary}</span>
      </button>
    </li>
  );
}

/** The post route: every dated island in order, then the ones that have always been there. */
function Timeline({ onOpen }: { onOpen: (id: string) => void }) {
  const stops = useMemo(() => [...chunks.filter((c) => c.date).sort(byDateDesc), ...chunks.filter((c) => !c.date)], []);
  return <ol className="route">{stops.map((c) => <Stop key={c.id} c={c} onOpen={onOpen} />)}</ol>;
}

export function ListViewModal() {
  const listView = useWorldStore((s) => s.listView);
  const openList = useWorldStore((s) => s.openList);
  const select = useWorldStore((s) => s.select);
  const open = listView !== null;

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const close = () => openList(null);
  useDialog(open, dialogRef, closeRef, close);

  const openChunk = (id: string) => {
    openList(null);
    select(id);
  };

  const modes = [
    { id: 'projects', label: 'Projects' },
    { id: 'timeline', label: 'Timeline' },
  ] as const;

  return (
    <AnimatePresence>
      {listView && (
        <motion.div
          key="backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="desk"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="list-title"
            initial={{ y: 60, rotate: -1.5 }}
            animate={{ y: 0, rotate: 0 }}
            exit={{ y: 40, rotate: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 26 }}
            className="letter list-panel"
          >
            <div className="letter-top">
              <h2 id="list-title">{listView === 'projects' ? 'Projects' : 'Timeline'}</h2>
              <div role="group" aria-label="List view" className="switch">
                {modes.map((m) => (
                  <button key={m.id} type="button" aria-pressed={listView === m.id} onClick={() => openList(m.id)}>{m.label}</button>
                ))}
              </div>
              <button ref={closeRef} type="button" onClick={close} aria-label="Close" className="icon-button"><CloseIcon /></button>
            </div>
            <div className="letter-scroll">
              {listView === 'projects' ? <ProjectsList onOpen={openChunk} /> : <Timeline onOpen={openChunk} />}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
