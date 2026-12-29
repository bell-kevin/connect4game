import { useSyncExternalStore } from 'react';

const query = () => window.matchMedia('(prefers-reduced-motion: reduce)');

/** False when the device is set to show less motion. */
export function useMotion(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const q = query();
      q.addEventListener('change', changed);
      return () => q.removeEventListener('change', changed);
    },
    () => !query().matches,
  );
}
