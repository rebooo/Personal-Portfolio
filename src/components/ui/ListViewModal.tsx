import { useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { chunks, dateKey, formatDate } from '../../data/loadChunks';
import { categoryStyle } from '../../data/categories';
import { useDialog } from '../../hooks/useDialog';
import { useWorldStore } from '../../state/useWorldStore';
import type { Chunk } from '../../types/chunk';
import { CategoryBadge } from './CategoryBadge';
import { Stamp } from './Stamp';
import { CloseIcon } from './icons';

const byDateDesc = (a: Chunk, b: Chunk) => {
  if (a.date && b.date) return dateKey(b.date).localeCompare(dateKey(a.date));
  if (a.date) return -1;
  if (b.date) return 1;
  return 0;
};

function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-1.5">
      {tags.map((t) => (
        <li key={t} className="rounded-sm border border-white/10 bg-white/10 px-2 py-0.5 text-xs text-slate-100">
          {t}
        </li>
      ))}
    </ul>
  );
}

function ProjectsList({ onOpen }: { onOpen: (id: string) => void }) {
  const items = useMemo(
    () =>
      chunks.filter((c) => c.category === 'project' || c.category === 'experience' || c.category === 'milestone').sort(byDateDesc),
    [],
  );
  if (items.length === 0) return <p className="text-slate-300">No projects yet.</p>;
  return (
    <ul className="grid gap-3">
      {items.map((c) => (
        <li key={c.id} className="project-entry flex flex-col rounded-sm border border-white/10 bg-white/5 p-4">
          <Stamp name={c.biome} />
          <div className="project-copy">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryBadge category={c.category} />
              {c.date && (
                <span className="font-pixel text-[10px] uppercase tracking-wider text-slate-300">{formatDate(c.date)}</span>
              )}
            </div>
            <h3 className="mt-3 text-lg font-bold leading-snug">{c.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-200">{c.summary}</p>
            <Tags tags={c.tags} />
          </div>
          <button
            type="button"
            onClick={() => onOpen(c.id)}
            className="mt-4 inline-flex min-h-11 items-center justify-center self-start rounded-sm bg-[#f2c180] px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-[#ffdc9a]"
          >
            View details
          </button>
        </li>
      ))}
    </ul>
  );
}

function TimelineItem({ c, onOpen }: { c: Chunk; onOpen: (id: string) => void }) {
  const style = categoryStyle(c.category);
  return (
    <li className="relative pb-6 pl-7 last:pb-0">
      <span aria-hidden className={`absolute -left-[7px] top-1.5 h-3.5 w-3.5 rounded-sm ring-4 ring-slate-950 ${style.dot}`} />
      <div className="font-pixel text-[11px] uppercase tracking-wider text-slate-300">
        {c.date ? formatDate(c.date) : 'Always here'}
      </div>
      <button
        type="button"
        onClick={() => onOpen(c.id)}
        className="mt-1 block w-full rounded-sm border border-white/10 bg-white/5 p-3 text-left transition-colors hover:bg-white/15"
      >
        <span className="flex flex-wrap items-center gap-2">
          <CategoryBadge category={c.category} />
          <Stamp name={c.biome} />
          <span className="text-base font-bold">{c.title}</span>
        </span>
        <span className="mt-1 block text-sm text-slate-200">{c.summary}</span>
      </button>
    </li>
  );
}

function Timeline({ onOpen }: { onOpen: (id: string) => void }) {
  const { dated, undated } = useMemo(
    () => ({
      dated: chunks.filter((c) => c.date).sort(byDateDesc),
      undated: chunks.filter((c) => !c.date),
    }),
    [],
  );
  return (
    <div className="space-y-6">
      {dated.length > 0 && (
        <ol className="ml-2 border-l-2 border-white/15">
          {dated.map((c) => (
            <TimelineItem key={c.id} c={c} onOpen={onOpen} />
          ))}
        </ol>
      )}
      {undated.length > 0 && (
        <section aria-labelledby="always-here">
          <h3 id="always-here" className="mb-3 font-pixel text-[11px] uppercase tracking-wider text-slate-300">
            Always here
          </h3>
          <ol className="ml-2 border-l-2 border-dashed border-white/15">
            {undated.map((c) => (
              <TimelineItem key={c.id} c={c} onOpen={onOpen} />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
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
          className="fixed inset-0 z-40 flex items-stretch justify-center bg-[#192b2b]/55 sm:items-center sm:p-6 sm:pt-24"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="list-title"
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="field-panel list-panel flex w-full flex-col overflow-hidden border border-white/10 bg-[#233331] pt-0 text-slate-50 sm:max-h-full sm:w-[min(92vw,880px)] sm:pt-0"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
              <div>
                <h2 id="list-title" className="text-xl font-bold">
                  {listView === 'projects' ? 'Projects' : 'Timeline'}
                </h2>
                <div role="group" aria-label="List view" className="mt-2 flex gap-1">
                  {modes.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={listView === m.id}
                      onClick={() => openList(m.id)}
                      className={`min-h-11 rounded-sm px-3 text-sm font-semibold transition-colors ${
                        listView === m.id ? 'bg-white text-slate-950' : 'bg-white/5 text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label="Close"
                className="flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-sm border border-white/10 bg-white/5 transition-colors hover:bg-white/15"
              >
                <CloseIcon />
              </button>
            </div>
            <div className="glass-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
              {listView === 'projects' ? <ProjectsList onOpen={openChunk} /> : <Timeline onOpen={openChunk} />}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
