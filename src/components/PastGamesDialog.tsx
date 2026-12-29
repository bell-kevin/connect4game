import { useMemo, useState } from 'react';
import { LEVELS } from '../engine/ai.ts';
import { cellOfMove, replay } from '../engine/rules.ts';
import { displayNames } from '../lib/match.ts';
import type { PastGame } from '../lib/match.ts';
import { Dialog } from './Dialog.tsx';
import { BackIcon, NextIcon } from './Icons.tsx';
import { MiniBoard } from './MiniBoard.tsx';

const levelName = (game: PastGame) => LEVELS.find((l) => l.level === game.level)!.name;

export function resultText(game: PastGame): string {
  if (game.winner === null) return 'Draw';
  if (game.mode === 'computer') return game.winner === 1 ? 'You won' : 'The computer won';
  if (game.mode === 'online' && game.winner === (game.you ?? 1)) return 'You won';
  return `${displayNames(game)[game.winner - 1]} won`;
}

function aboutText(game: PastGame): string {
  const [red, yellow] = displayNames(game);
  const who =
    game.mode === 'computer' ? `Computer on ${levelName(game)}`
    : game.mode === 'online' ? `Online against ${game.you === 2 ? red : yellow}`
    : game.winner === null ? `${red} and ${yellow}`
    : `Against ${game.winner === 1 ? yellow : red}`;
  return `${who}, ${game.moves.length} discs`;
}

function when(at: number): string {
  if (at === 0) return '';
  return new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Steps through a finished game, one disc at a time. */
export function Replay({ game }: { game: PastGame }) {
  const total = game.moves.length;
  const [at, setAt] = useState(total);
  const states = useMemo(() => replay(game.moves, game.starter), [game]);
  const state = states[at];
  const names = displayNames(game);
  const mover = at === 0 ? null : states[at - 1].toMove;
  const text =
    at === 0 || mover === null ? 'The empty board'
    : `Disc ${at} of ${total}: ${names[mover - 1]}, column ${game.moves[at - 1] + 1}`;
  return (
    <div className="replay">
      <MiniBoard
        board={state.board} line={state.line} last={at > 0 ? cellOfMove(game.moves, at - 1) : null}
        className="big" label={text}
      />
      <p className="replay-text" aria-live="polite">{text}</p>
      <div className="replay-bar">
        <button type="button" className="icon-button" onClick={() => setAt(at - 1)} disabled={at === 0} aria-label="One disc back"><BackIcon /></button>
        <input type="range" min={0} max={total} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="Disc" aria-valuetext={text} />
        <button type="button" className="icon-button" onClick={() => setAt(at + 1)} disabled={at === total} aria-label="One disc on"><NextIcon /></button>
      </div>
    </div>
  );
}

export function ReplayDialog({ game, onClose }: { game: PastGame; onClose: () => void }) {
  return (
    <Dialog title={resultText(game)} onClose={onClose}>
      <Replay game={game} />
    </Dialog>
  );
}

interface Props {
  games: readonly PastGame[];
  onClose: () => void;
  onClear: () => void;
}

export function PastGamesDialog({ games, onClose, onClear }: Props) {
  const [picked, setPicked] = useState<PastGame | null>(null);
  const [asking, setAsking] = useState(false);

  if (picked) {
    return (
      <Dialog title={resultText(picked)} onClose={onClose} onBack={() => setPicked(null)}>
        <Replay game={picked} />
      </Dialog>
    );
  }
  return (
    <Dialog title="Past games" onClose={onClose}>
      {games.length === 0 ? (
        <p className="note">Every game you finish shows up here on its own, so you can play it back. It stays on this device.</p>
      ) : (
        <>
          <ul className="past">
            {games.map((game, i) => {
              const { board, line } = replay(game.moves, game.starter)[game.moves.length];
              return (
                <li key={`${game.at}-${i}`}>
                  <button type="button" onClick={() => setPicked(game)}>
                    <MiniBoard board={board} line={line} />
                    <span>
                      <strong>{resultText(game)}</strong>
                      <span>{aboutText(game)}</span>
                      <span>{when(game.at)}</span>
                    </span>
                    <NextIcon />
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" className="link-button danger" onClick={() => { if (asking) onClear(); setAsking(!asking); }}>
            {asking ? 'Tap again to clear them all' : 'Clear past games'}
          </button>
        </>
      )}
    </Dialog>
  );
}
