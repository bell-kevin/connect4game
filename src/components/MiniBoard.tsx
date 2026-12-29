import { COLS, ROWS, colOf, rowOf } from '../engine/rules.ts';
import type { Cell } from '../engine/rules.ts';

interface MiniBoardProps {
  board: readonly Cell[];
  line?: readonly number[];
  /** Ring this cell, for example the last disc dropped. */
  last?: number | null;
  /** Said by screen readers; leave it out when the text beside the board says it all. */
  label?: string;
  className?: string;
}

const xy = (cell: number) => ({ x: 56 + colOf(cell) * 98, y: 56 + (ROWS - 1 - rowOf(cell)) * 98 });

/** A still picture of a board, for past games and the rules. */
export function MiniBoard({ board, line = [], last = null, label, className = '' }: MiniBoardProps) {
  const winning = new Set(line);
  return (
    <svg
      className={`mini-board ${className}`} viewBox={`0 0 ${98 * COLS + 14} ${98 * ROWS + 14}`}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    >
      <rect className="mini-rack" width={98 * COLS + 14} height={98 * ROWS + 14} rx="42" />
      {board.map((cell, i) => {
        const { x, y } = xy(i);
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <circle className="mini-hole" r="41" />
            {cell !== 0 && (
              <g className={line.length > 0 && !winning.has(i) ? 'dim' : undefined}><use href={`#disc-${cell}`} transform="scale(0.89)" /></g>
            )}
            {(winning.has(i) || i === last) && <circle className="mini-ring" r="41" />}
          </g>
        );
      })}
    </svg>
  );
}
