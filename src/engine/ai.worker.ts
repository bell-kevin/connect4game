import { chooseMove } from './ai.ts';
import type { Level } from './ai.ts';
import type { Cell, Player } from './rules.ts';

export interface AiRequest {
  id: number;
  board: readonly Cell[];
  player: Player;
  level: Level;
  timeMs?: number;
}
export interface AiResponse {
  id: number;
  col: number;
}

self.onmessage = (event: MessageEvent<AiRequest>) => {
  const { id, board, player, level, timeMs } = event.data;
  const answer: AiResponse = { id, col: chooseMove(board, player, { level, timeMs }).col };
  self.postMessage(answer);
};
