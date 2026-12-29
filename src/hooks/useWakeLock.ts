import { useEffect } from 'react';

const PATIENCE_MS = 5 * 60_000;

/**
 * Keeps the screen on while `active`, where the browser allows it, so the phone
 * doesn't lock while someone thinks. It gives up five minutes after `beat` last
 * changed, so a game left on the table doesn't run the battery down.
 */
export function useWakeLock(active: boolean, beat: unknown): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = () => {
      if (stopped || document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (stopped) void l.release();
          else lock = l;
        })
        .catch(() => {
          /* not allowed right now, for example in battery saver */
        });
    };
    const stop = () => {
      stopped = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => {});
      lock = null;
    };
    request();
    // The browser drops the lock when the page is hidden; take it again on return.
    document.addEventListener('visibilitychange', request);
    const giveUp = setTimeout(stop, PATIENCE_MS);
    return () => {
      clearTimeout(giveUp);
      stop();
    };
  }, [active, beat]);
}
