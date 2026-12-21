import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { chunks } from '../../data/loadChunks';
import { TOTAL_BOOS, booPins, useWorldStore } from '../../state/useWorldStore';
import type { Biome } from '../../types/chunk';

const SAYS: Record<Biome, string> = {
  plains: 'Boo! …it’s warm in there.',
  workshop: 'Boo! I was being ore.',
  library: 'Shhh. I mean, boo.',
  beacon: 'Boo! Any post for me?',
  mountain: 'Oh! I’m in the bath!',
  arcade: 'Boo! High score!',
};
const HINTS: Record<Biome, string> = {
  plains: 'The mill’s chimney smokes even in summer.',
  workshop: 'Something rattles in the mine cart.',
  library: 'One book on the shelf is looking back.',
  beacon: 'The pillar box has two shadows.',
  mountain: 'Who runs a bath on a volcano?',
  arcade: 'The tent has a bump that moves.',
};

/** Face of Boo, in the same twelve-pixel hand as the map stamps. */
export function BooFace({ shy = false }: { shy?: boolean }) {
  const rows = shy
    ? ['............', '....kkkk....', '...k....k...', '..k......k..', '..k......k..', '..k......k..', '..k......k..', '..k......k..', '..k......k..', '..k.kk.k.k..', '...k..k.k...', '............']
    : ['............', '....kkkk....', '...kwwwwk...', '..kwwwwwwk..', '..kwkwwkwk..', '..kwkwwkwk..', '..kpwwwwpk..', '..kwwkkwwk..', '..kwwwwwwk..', '..kwkkwkwk..', '...k..k.k...', '............'];
  const ink: Record<string, string> = { k: 'var(--ink)', w: '#fffdf6', p: '#ffa9b8' };
  return (
    <svg viewBox="0 0 12 12" className="stamp" shapeRendering="crispEdges" aria-hidden="true">
      {rows.flatMap((row, y) => [...row].map((c, x) => (c === '.' ? null : <rect key={`${x}${y}`} x={x} y={y} width="1" height="1" fill={ink[c]} />)))}
    </svg>
  );
}

/** Buttons that ride on the hidden ghosts, what they say when caught, and the thank-you at the end. */
export function BooLayer() {
  const found = useWorldStore((s) => s.found);
  const findBoo = useWorldStore((s) => s.findBoo);
  const listOpen = useWorldStore((s) => s.listView !== null);
  const [speech, setSpeech] = useState<{ text: string; x: number; y: number; id: string } | null>(null);
  const [finale, setFinale] = useState(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const spot = (id: string, biome: Biome, node: HTMLButtonElement) => {
    const r = node.getBoundingClientRect();
    findBoo(id);
    setSpeech({ text: SAYS[biome], x: Math.min(window.innerWidth - 120, Math.max(120, r.left + r.width / 2)), y: Math.max(120, r.top), id });
    timers.current.push(window.setTimeout(() => setSpeech(null), 2600));
    if (found.length + 1 >= TOTAL_BOOS) {
      timers.current.push(
        window.setTimeout(() => {
          useWorldStore.getState().select(null);
          useWorldStore.getState().openList(null);
          useWorldStore.getState().setTime(1);
          setFinale(true);
        }, 2400),
        window.setTimeout(() => setFinale(false), 14000),
      );
    }
  };

  return (
    <div className="boo-layer" style={{ display: listOpen ? 'none' : undefined }}>
      {chunks.filter((c) => !c.model && !found.includes(c.id)).map((c) => (
        <button
          key={c.id}
          type="button"
          aria-label="A small ghost is peeking out. Say hello"
          ref={(node) => {
            if (node) booPins.set(c.id, { node, hoverSince: 0 });
            else booPins.delete(c.id);
          }}
          onPointerEnter={() => { const p = booPins.get(c.id); if (p) p.hoverSince = performance.now(); }}
          onPointerLeave={() => { const p = booPins.get(c.id); if (p) p.hoverSince = 0; }}
          onClick={(e) => spot(c.id, c.biome, e.currentTarget)}
        />
      ))}
      <AnimatePresence>
        {speech && (
          <motion.p
            key={speech.id}
            role="status"
            className="boo-says"
            style={{ left: speech.x, top: speech.y }}
            initial={{ opacity: 0, scale: 0.4, x: '-50%', y: '-70%' }}
            animate={{ opacity: 1, scale: 1, x: '-50%', y: '-120%' }}
            exit={{ opacity: 0, x: '-50%', y: '-160%' }}
            transition={{ type: 'spring', stiffness: 520, damping: 20 }}
          >
            {speech.text}
          </motion.p>
        )}
        {finale && (
          <motion.div
            key="finale"
            role="status"
            className="boo-finale"
            initial={{ opacity: 0, y: 26 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.7 }}
          >
            <strong>You found every Boo</strong>
            <span>The islands light their lanterns for you, tonight and every night you visit.</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Appears once the first ghost is found: who has been met, and a nudge towards the rest. */
export function BooLog() {
  const found = useWorldStore((s) => s.found);
  const scatter = useWorldStore((s) => s.scatterBoos);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);
  if (found.length === 0) return null;
  const all = found.length >= TOTAL_BOOS;
  return (
    <div className="boo-log" ref={box}>
      <button type="button" aria-expanded={open} aria-label={`Boo log: ${found.length} of ${TOTAL_BOOS} found`} title="Boo log" onClick={() => setOpen(!open)}>
        <BooFace />
        <span>{found.length}/{TOTAL_BOOS}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="boo-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.16 }}>
            <h2>{all ? 'Everyone’s out' : 'Boo log'}</h2>
            <ul>
              {chunks.filter((c) => !c.model).map((c) => (
                <li key={c.id} data-found={found.includes(c.id)}>
                  <BooFace shy={!found.includes(c.id)} />
                  <span>{found.includes(c.id) ? c.title : HINTS[c.biome]}</span>
                </li>
              ))}
            </ul>
            {all && <button type="button" onClick={() => { scatter(); setOpen(false); }}>Let them hide again</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
