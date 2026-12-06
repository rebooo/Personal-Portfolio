import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { useWorldStore } from '../../state/useWorldStore';

/** Dev-only: exposes renderer internals on `window.__world` for debugging / headless measurements. */
export function DevProbe() {
  const state = useThree();
  useEffect(() => {
    (window as unknown as { __world?: unknown }).__world = { three: state, store: useWorldStore };
  }, [state]);
  return null;
}
