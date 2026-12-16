import { useMemo, useRef, type ComponentType, type SVGProps } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { chunks, formatDate, getChunk } from '../../data/loadChunks';
import { linkHref, type LinkKind } from '../../lib/links';
import { useDialog } from '../../hooks/useDialog';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useWorldStore } from '../../state/useWorldStore';
import type { Chunk } from '../../types/chunk';
import { Stamp } from './Stamp';
import { CategoryBadge } from './CategoryBadge';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  FileIcon,
  GithubIcon,
  GlobeIcon,
  LinkedinIcon,
  MailIcon,
  PlayIcon,
} from './icons';

const LINK_META: { key: LinkKind; label: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { key: 'github', label: 'GitHub', Icon: GithubIcon },
  { key: 'demo', label: 'Live demo', Icon: PlayIcon },
  { key: 'external', label: 'Website', Icon: GlobeIcon },
  { key: 'resume', label: 'Resume', Icon: FileIcon },
  { key: 'linkedin', label: 'LinkedIn', Icon: LinkedinIcon },
  { key: 'email', label: 'Email', Icon: MailIcon },
];

function Content({ chunk }: { chunk: Chunk }) {
  const paragraphs = useMemo(
    () =>
      typeof chunk.content === 'string'
        ? chunk.content
            .split(/\n\s*\n/)
            .map((p) => p.trim())
            .filter(Boolean)
        : [],
    [chunk.content],
  );
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-slate-200">
      {Array.isArray(chunk.content) ? (
        <ul className="space-y-2.5">
          {chunk.content.map((line, i) => (
            <li key={i} className="flex gap-3">
              <span aria-hidden className="mt-[0.55rem] h-2 w-2 shrink-0 bg-[#f2c180]" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      ) : (
        paragraphs.map((p, i) => <p key={i}>{p}</p>)
      )}
    </div>
  );
}

export function ChunkDrawer() {
  const selectedId = useWorldStore((s) => s.selectedId);
  const select = useWorldStore((s) => s.select);
  const narrow = useMediaQuery('(max-width: 767px)');
  const chunk = getChunk(selectedId);
  const open = !!chunk;

  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useDialog(open, dialogRef, closeRef, () => select(null));

  const index = chunk ? chunks.findIndex((c) => c.id === chunk.id) : -1;
  const prev = chunks.length > 1 && index >= 0 ? chunks[(index - 1 + chunks.length) % chunks.length] : null;
  const next = chunks.length > 1 && index >= 0 ? chunks[(index + 1) % chunks.length] : null;

  return (
    <AnimatePresence>
      {chunk && (
        <motion.aside
          key="drawer"
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="drawer-title"
          initial={narrow ? { y: '100%' } : { x: '110%' }}
          animate={{ x: 0, y: 0 }}
          exit={narrow ? { y: '100%' } : { x: '110%' }}
          transition={{ type: 'spring', stiffness: 300, damping: 32 }}
          className="field-panel chunk-drawer fixed inset-0 z-50 flex flex-col overflow-hidden border border-white/10 bg-[#233331] text-slate-50 md:inset-auto md:bottom-3 md:right-3 md:top-[76px] md:w-[min(46vw,560px)]"
        >
          <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
            <div className="flex flex-wrap items-center gap-3">
              <Stamp name={chunk.biome} /><CategoryBadge category={chunk.category} />
              {chunk.date && (
                <time dateTime={chunk.date} className="font-pixel text-[11px] uppercase tracking-wider text-slate-300">
                  {formatDate(chunk.date)}
                </time>
              )}
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={() => select(null)}
              aria-label="Close"
              className="-mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-white/10 bg-white/5 transition-colors hover:bg-white/15"
            >
              <CloseIcon />
            </button>
          </div>

          <div key={chunk.id} className="glass-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
            <motion.div
              key={chunk.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="space-y-5"
            >
              <h2 id="drawer-title" className="text-3xl font-bold leading-tight tracking-tight">
                {chunk.title}
              </h2>
              <p className="text-lg leading-snug text-slate-50/95">{chunk.summary}</p>

              {chunk.tags.length > 0 && (
                <ul className="flex flex-wrap gap-2" aria-label="Tags">
                  {chunk.tags.map((t) => (
                    <li
                      key={t}
                      className="rounded-sm border border-white/10 bg-white/10 px-2.5 py-1 text-xs font-medium text-slate-100"
                    >
                      {t}
                    </li>
                  ))}
                </ul>
              )}

              <Content chunk={chunk} />

              {chunk.sections?.map(section => (
                <section key={section.title} className="record-section">
                  <h3>{section.title}</h3>
                  <ul>
                    {section.entries.map(entry => <li key={entry}>{entry}</li>)}
                  </ul>
                </section>
              ))}

              {chunk.links && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {LINK_META.filter(({ key }) => chunk.links?.[key]).map(({ key, label, Icon }) => {
                    const href = linkHref(key, chunk.links![key]!);
                    const external = !href.startsWith('mailto:');
                    return (
                      <a
                        key={key}
                        href={href}
                        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                        className="inline-flex min-h-11 items-center gap-2 rounded-sm bg-[#f2c180] px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-[#ffdc9a]"
                      >
                        <Icon className="h-4 w-4" />
                        {label}
                      </a>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </div>

          {prev && next && (
            <footer className="grid grid-cols-2 gap-2 border-t border-white/10 p-3">
              <button
                type="button"
                onClick={() => select(prev.id)}
                className="flex min-h-11 min-w-0 items-center gap-2 rounded-sm border border-white/10 bg-white/5 px-3 text-left text-sm transition-colors hover:bg-white/15"
              >
                <ArrowLeftIcon className="h-4 w-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block font-pixel text-[9px] uppercase tracking-wider text-slate-400">Prev</span>
                  <span className="block truncate font-semibold">{prev.title}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => select(next.id)}
                className="flex min-h-11 min-w-0 items-center justify-end gap-2 rounded-sm border border-white/10 bg-white/5 px-3 text-right text-sm transition-colors hover:bg-white/15"
              >
                <span className="min-w-0">
                  <span className="block font-pixel text-[9px] uppercase tracking-wider text-slate-400">Next</span>
                  <span className="block truncate font-semibold">{next.title}</span>
                </span>
                <ArrowRightIcon className="h-4 w-4 shrink-0" />
              </button>
            </footer>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
