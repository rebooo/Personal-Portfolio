import { motion } from 'framer-motion';

/** The sky you are about to arrive in, before anything is in it. */
export function LoadingOverlay() {
  return (
    <motion.div role="status" aria-live="polite" initial={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.9, ease: 'easeOut' }} className="arrival">
      <p>Coming up through the clouds</p>
    </motion.div>
  );
}
