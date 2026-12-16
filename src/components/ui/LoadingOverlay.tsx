import { motion } from 'framer-motion';
import { Stamp } from './Stamp';

export function LoadingOverlay() {
  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[#243853]"
    >
      <span className="portrait"><Stamp name="jimmy" /></span>
      <p className="font-pixel text-xs uppercase tracking-widest text-slate-100">Charting the islands…</p>
    </motion.div>
  );
}
