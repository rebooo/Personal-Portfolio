import { AnimatePresence, motion } from 'framer-motion';
import { useWorldStore } from '../../state/useWorldStore';
import { MoonIcon, SunIcon } from './icons';

export function DayNightToggle() {
  const isNight = useWorldStore((s) => s.isNight);
  const toggle = useWorldStore((s) => s.toggleNight);
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={isNight}
      aria-label="Night mode"
      title={isNight ? 'Switch to day' : 'Switch to night'}
      className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-white/10 bg-white/5 text-slate-50 transition-colors hover:bg-white/15"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={isNight ? 'moon' : 'sun'}
          initial={{ rotate: -80, scale: 0.4, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          exit={{ rotate: 80, scale: 0.4, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className={isNight ? 'text-sky-200' : 'text-amber-300'}
        >
          {isNight ? <MoonIcon /> : <SunIcon />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
