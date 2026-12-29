import { replay } from '../engine/rules.ts';
import { Dialog } from './Dialog.tsx';
import { MiniBoard } from './MiniBoard.tsx';

const EXAMPLES = [
  { name: 'Across', moves: [2, 2, 3, 3, 4, 4, 5] },
  { name: 'Up', moves: [3, 4, 3, 4, 3, 4, 3] },
  { name: 'Diagonal', moves: [1, 2, 2, 3, 3, 4, 3, 4, 4, 1, 4] },
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How to play" onClose={onClose}>
      <p>Take turns dropping discs. The first to get four in a row wins.</p>
      <ul className="examples">
        {EXAMPLES.map(({ name, moves }) => {
          const { board, line } = replay(moves, 1)[moves.length];
          return (
            <li key={name}>
              <MiniBoard board={board} line={line} />
              <span>{name}</span>
            </li>
          );
        })}
      </ul>
      <ul className="points">
        <li><strong>Drop a disc:</strong> tap a column.</li>
        <li><strong>Take aim first:</strong> keep your finger down and slide, then let go. Slide off the board to change your mind.</li>
        <li><strong>Slipped?</strong> Undo takes the last disc back.</li>
        <li><strong>Next game:</strong> whoever went second goes first.</li>
        <li><strong>Draw:</strong> the board is full and nobody has four.</li>
        <li><strong>Apart from each other?</strong> Tap Online and send the link. You each play on your own phone or computer.</li>
      </ul>
      <p className="note keys">
        On a keyboard: <kbd>1</kbd> to <kbd>7</kbd> drop a disc, or use the arrow keys and <kbd>Enter</kbd>. <kbd>U</kbd> undo, <kbd>R</kbd> redo, <kbd>N</kbd> new game.
      </p>
    </Dialog>
  );
}
