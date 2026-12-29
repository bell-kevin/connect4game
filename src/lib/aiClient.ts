import { chooseMove } from '../engine/ai.ts';
import type { Level } from '../engine/ai.ts';
import type { AiRequest, AiResponse } from '../engine/ai.worker.ts';
import type { Cell, Player } from '../engine/rules.ts';

const FAILED = -2;
const CANCELLED = -3;

/**
 * Asks the computer player for a move. The search runs in a Web Worker, so the
 * board stays smooth, or on the page itself where workers aren't allowed. A new
 * request cancels the one before, so a stale answer never lands on the board.
 */
export class AiClient {
  private worker: Worker | null = null;
  private workersFailed = false;
  private latest = 0;
  private waiting: { id: number; resolve: (col: number) => void } | null = null;

  private getWorker(): Worker | null {
    if (this.worker || this.workersFailed) return this.worker;
    try {
      const worker = new Worker(new URL('../engine/ai.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<AiResponse>) => {
        if (this.waiting?.id !== event.data.id) return;
        const { resolve } = this.waiting;
        this.waiting = null;
        resolve(event.data.col);
      };
      worker.onerror = () => {
        this.workersFailed = true;
        this.stop(FAILED);
      };
      this.worker = worker;
    } catch {
      this.workersFailed = true;
    }
    return this.worker;
  }

  private stop(answer: number): void {
    this.worker?.terminate();
    this.worker = null;
    const { waiting } = this;
    this.waiting = null;
    waiting?.resolve(answer);
  }

  /** Resolves with a column, or null if the request was cancelled. */
  async request(board: readonly Cell[], player: Player, level: Level, timeMs: number): Promise<number | null> {
    this.cancel();
    const id = ++this.latest;
    const worker = this.getWorker();
    if (worker) {
      const col = await new Promise<number>((resolve) => {
        this.waiting = { id, resolve };
        const message: AiRequest = { id, board, player, level, timeMs };
        worker.postMessage(message);
      });
      if (col === CANCELLED || id !== this.latest) return null;
      if (col !== FAILED) return col;
    }
    // On the page itself: let it draw first, and think for a shorter time.
    await new Promise((r) => setTimeout(r, 30));
    if (id !== this.latest) return null;
    return chooseMove(board, player, { level, timeMs: Math.min(timeMs, 400) }).col;
  }

  cancel(): void {
    this.latest++;
    if (this.waiting) this.stop(CANCELLED);
  }

  dispose(): void {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
  }
}
