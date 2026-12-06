import { motion } from 'framer-motion';
import { GrassBlockIcon } from './icons';

export function LoadingOverlay() {
  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[#2f5f66]"
    >
      <motion.div animate={{ y: [0, -8, 0] }} transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}>
        <GrassBlockIcon width={56} height={56} />
      </motion.div>
      <p className="font-pixel text-xs uppercase tracking-widest text-slate-100">Generating chunks…</p>
    </motion.div>
  );
}
