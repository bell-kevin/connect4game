/**
 * A connection check people can run before a game. It started out in Ten
 * Thousand (https://github.com/bell-kevin/ten-thousand).
 *
 * It asks three things of this device's network: can it reach the free server
 * that introduces the two, does it show a public address (which the direct way
 * needs), and does a message get through the backup. None of it needs a second
 * device.
 */
import { ADDRESS_SERVERS, reachesServer } from './line.ts';
import { mailboxWorks } from './mailbox.ts';

export interface CheckResult {
  /** Whether this browser can connect to another one at all. */
  browser: boolean;
  server: boolean;
  direct: boolean;
  backup: boolean;
}

/** Whether an address server tells this device its public address. */
async function showsAddress(waitMs: number): Promise<boolean> {
  if (typeof RTCPeerConnection === 'undefined') return false;
  const pc = new RTCPeerConnection({ iceServers: ADDRESS_SERVERS });
  try {
    return await new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), waitMs);
      pc.onicecandidate = (e) => { if (e.candidate && / typ srflx/.test(e.candidate.candidate)) resolve(true); };
      pc.createDataChannel('check');
      pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(() => resolve(false));
    });
  } finally {
    pc.close();
  }
}

/** Runs the checks side by side; takes up to about 10 seconds. */
export async function checkConnection(): Promise<CheckResult> {
  const [server, direct, backup] = await Promise.all([reachesServer(9000), showsAddress(6000), mailboxWorks(10_000)]);
  return { browser: typeof RTCPeerConnection !== 'undefined', server, direct, backup };
}
