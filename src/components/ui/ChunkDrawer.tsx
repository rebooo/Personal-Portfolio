import { useEffect, useMemo, useRef, useState, type ComponentType, type RefObject, type SVGProps } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { chunks, formatDate, getChunk, getLatestChunk } from '../../data/loadChunks';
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

interface LetterProps {
  chunk: Chunk;
  titleId?: string;
  closeRef?: RefObject<HTMLButtonElement | null>;
  onClose?: () => void;
}

/** What is written on the drawer's paper. */
function Letter({ chunk, titleId, closeRef, onClose }: LetterProps) {
  const select = useWorldStore((s) => s.select);
  const index = chunks.findIndex((c) => c.id === chunk.id);
  const prev = chunks.length > 1 && index >= 0 ? chunks[(index - 1 + chunks.length) % chunks.length] : null;
  const next = chunks.length > 1 && index >= 0 ? chunks[(index + 1) % chunks.length] : null;

  return (
    <>
      <div className="letter-top">
        <CategoryBadge category={chunk.category} />
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="icon-button"><CloseIcon /></button>
      </div>

      <div key={chunk.id} className="letter-scroll">
        <motion.div key={chunk.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
          <div className="letter-head">
            <div>
              <h2 id={titleId}>{chunk.title}</h2>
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
    </>
  );
}

/**
 * The first letter of a visit used to pay for the drawer's fonts and first styling in the middle of its slide. Once the
 * map is up and the visitor is idle, fetch the faces, then lay out one unseen letter and throw it away.
 */
function useWarmLetter() {
  const sceneReady = useWorldStore((s) => s.sceneReady);
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (!sceneReady) return;
    // A missing face only means the old behaviour.
    for (const face of ['400 1em Bungee', '400 1em "DM Sans"', '700 1em "Space Grotesk"']) document.fonts?.load(face).catch(() => {});
    let idle = 0, removal = 0;
    // After the islands have risen. Safari has no idle callback.
    const timer = window.setTimeout(() => {
      const show = () => {
        setWarm(true);
        removal = window.setTimeout(() => setWarm(false), 400);
      };
      if (window.requestIdleCallback) idle = window.requestIdleCallback(show, { timeout: 2000 });
      else show();
    }, 3200);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(removal);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, [sceneReady]);
  return warm;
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

  const warm = useWarmLetter();
  const sample = warm && !chunk ? getLatestChunk() ?? chunks[0] : undefined;

  return (
    <>
      {/* Wrapped, so the sibling rules for an open drawer do not see it. */}
      {sample && (
        <div inert aria-hidden="true" style={{ visibility: 'hidden' }}>
          <aside className="letter chunk-drawer"><Letter chunk={sample} /></aside>
        </div>
      )}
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
            <Letter chunk={chunk} titleId="drawer-title" closeRef={closeRef} onClose={() => select(null)} />
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
