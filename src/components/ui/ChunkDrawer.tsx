import { useMemo, useRef, type ComponentType, type SVGProps } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { chunks, formatDate, getChunk } from '../../data/loadChunks';
import { linkHref, type LinkKind } from '../../lib/links';
import { useDialog } from '../../hooks/useDialog';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useWorldStore } from '../../state/useWorldStore';
import type { Chunk } from '../../types/chunk';
import { CategoryBadge } from './CategoryBadge';
import { Postage } from './Postage';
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
    <div className="letter-body">
      {Array.isArray(chunk.content) ? (
        <ul>{chunk.content.map((line, i) => <li key={i}>{line}</li>)}</ul>
      ) : (
        paragraphs.map((p, i) => <p key={i}>{p}</p>)
      )}
    </div>
  );
}

/** Every island writes back: its details arrive as an airmail letter, stamped and postmarked. */
export function ChunkDrawer() {
  const selectedId = useWorldStore((s) => s.selectedId);
  const select = useWorldStore((s) => s.select);
  const narrow = useMediaQuery('(max-width: 767px) and (min-height: 571px), (max-width: 767px) and (orientation: portrait)');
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
          initial={narrow ? { y: '105%', rotate: 0 } : { x: '112%', rotate: 5 }}
          animate={{ x: 0, y: 0, rotate: 0 }}
          exit={narrow ? { y: '105%' } : { x: '112%', rotate: 4 }}
          transition={{ type: 'spring', stiffness: 210, damping: 25 }}
          className="letter chunk-drawer"
        >
          <div className="letter-top">
            <CategoryBadge category={chunk.category} />
            <button ref={closeRef} type="button" onClick={() => select(null)} aria-label="Close" className="icon-button"><CloseIcon /></button>
          </div>

          <div key={chunk.id} className="letter-scroll">
            <motion.div key={chunk.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
              <div className="letter-head">
                <div>
                  <h2 id="drawer-title">{chunk.title}</h2>
                  <p className="lead">{chunk.summary}</p>
                </div>
                <Postage name={chunk.biome} date={chunk.date} />
              </div>

              <Content chunk={chunk} />

              {chunk.sections?.map(section => (
                <section key={section.title} className="record">
                  <h3>{section.title}</h3>
                  <ul>{section.entries.map(entry => <li key={entry}>{entry}</li>)}</ul>
                </section>
              ))}

              {chunk.tags.length > 0 && (
                <ul className="tags" aria-label="Tags">{chunk.tags.map((t) => <li key={t}>{t}</li>)}</ul>
              )}

              {chunk.links && (
                <div className="letter-links">
                  {LINK_META.filter(({ key }) => chunk.links?.[key]).map(({ key, label, Icon }, i) => {
                    const href = linkHref(key, chunk.links![key]!);
                    const external = !href.startsWith('mailto:');
                    return (
                      <a key={key} href={href} data-first={i === 0} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                        <Icon className="h-4 w-4" />{label}
                      </a>
                    );
                  })}
                </div>
              )}
              {chunk.date && <p className="sr-only">{formatDate(chunk.date)}</p>}
            </motion.div>
          </div>

          {prev && next && (
            <footer>
              <button type="button" onClick={() => select(prev.id)} aria-label={`Previous island: ${prev.title}`}>
                <ArrowLeftIcon className="h-4 w-4 shrink-0" /><span>{prev.title}</span>
              </button>
              <button type="button" onClick={() => select(next.id)} aria-label={`Next island: ${next.title}`}>
                <span>{next.title}</span><ArrowRightIcon className="h-4 w-4 shrink-0" />
              </button>
            </footer>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
