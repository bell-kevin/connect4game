import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { COLS, ROWS, cellAt, colOf, landingRow, rowOf } from '../engine/rules.ts';
import type { Cell, Player } from '../engine/rules.ts';
import {
  CELL, HAND_Y, HEIGHT, RACK_BOTTOM, RACK_TOP, SIDE, WIDTH, dropKeyframes, xOf, yOf,
} from '../lib/drop.ts';

export interface PlacedDisc {
  id: string;
  cell: number;
  player: Player;
}

interface BoardProps {
  board: readonly Cell[];
  /** The discs on the board, oldest first. Keep the same array while nothing changes. */
  discs: readonly PlacedDisc[];
  /** Changes when a new game starts: the old discs then fall out of the bottom. */
  game: number;
  /** Discs from this one on (counting from 0) drop in; the ones before are simply there. */
  dropFrom: number;
  /** The disc waiting above the board, or null when there's none to show. */
  hand: Player | null;
  /** True while a person may drop a disc. */
  open: boolean;
  /** The column the computer is about to play, so its disc can move over it. */
  computerAim: number | null;
  hint: number | null;
  winLine: readonly number[];
  motion: boolean;
  names: readonly [string, string];
  onDrop: (col: number) => void;
}

const HOLE = 41.5;
const holes = Array.from({ length: COLS * ROWS }, (_, cell) => ({ x: xOf(colOf(cell)), y: yOf(rowOf(cell)) }));
const ring = (x: number, y: number) => `M${x - HOLE} ${y}a${HOLE} ${HOLE} 0 1 0 ${2 * HOLE} 0a${HOLE} ${HOLE} 0 1 0 ${-2 * HOLE} 0Z`;

function rounded(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
}

const RACK = rounded(2, RACK_TOP, WIDTH - 4, RACK_BOTTOM - RACK_TOP, 34) + holes.map((h) => ring(h.x, h.y)).join('');
const strip = (col: number) =>
  rounded(SIDE + col * CELL + 2, RACK_TOP + 8, CELL - 4, RACK_BOTTOM - RACK_TOP - 16, 22) +
  Array.from({ length: ROWS }, (_, row) => ring(xOf(col), yOf(row))).join('');

const percent = (n: number) => `${(100 * n) / WIDTH}%`;

function DroppedDisc({ disc, falls, dim, wins }: { disc: PlacedDisc; falls: boolean; dim: boolean; wins: number }) {
  const inner = useRef<SVGGElement>(null);
  const row = rowOf(disc.cell);
  // Only when the disc first appears: it falls into place, or is simply there.
  const [fallsIn] = useState(falls);
  useLayoutEffect(() => {
    if (!fallsIn) return;
    const { frames, duration } = dropKeyframes(row);
    const animation = inner.current?.animate(frames, { duration, fill: 'backwards' });
    return () => animation?.cancel();
  }, [fallsIn, row]);
  return (
    <g transform={`translate(${xOf(colOf(disc.cell))} ${yOf(row)})`} className={dim ? 'dim' : undefined}>
      <g ref={inner}>
        <use
          href={`#disc-${disc.player}`}
          className={wins >= 0 ? 'winning' : undefined}
          style={wins >= 0 ? { animationDelay: `${wins * 90}ms` } : undefined}
        />
      </g>
    </g>
  );
}

/** A disc on its way out: back up when it's taken back, down when the board is emptied. */
function LeavingDisc({ disc, way }: { disc: PlacedDisc; way: 'up' | 'down' }) {
  const inner = useRef<SVGGElement>(null);
  const col = colOf(disc.cell);
  const y = yOf(rowOf(disc.cell));
  useLayoutEffect(() => {
    const up = way === 'up';
    const distance = up ? HAND_Y - y : HEIGHT + 60 - y;
    const animation = inner.current?.animate(
      [{ transform: 'none' }, { transform: `translateY(${distance}px)` }],
      up
        ? { duration: 240, easing: 'cubic-bezier(0.3, 0, 0.3, 1)', fill: 'forwards' }
        : { duration: 460, delay: ((col * 5) % 7) * 22, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'both' },
    );
    return () => animation?.cancel();
  }, [way, y, col]);
  return (
    <g transform={`translate(${xOf(col)} ${y})`}>
      <g ref={inner}>
        <use href={`#disc-${disc.player}`} />
      </g>
    </g>
  );
}

export function Board(props: BoardProps) {
  const { board, discs, game, dropFrom, hand, open, computerAim, hint, winLine, motion, names, onDrop } = props;

  /* ---------------- where the player is aiming ---------------- */

  const [aim, setAim] = useState<number | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const finger = useRef<number | null>(null);
  const ignoreClicksUntil = useRef(0);

  const columnAt = (event: PointerEvent): number | null => {
    const box = area.current!.getBoundingClientRect();
    const slack = 44;
    if (event.clientX < box.left - slack || event.clientX > box.right + slack) return null;
    if (event.clientY < box.top - slack || event.clientY > box.bottom + 2 * slack) return null;
    const x = ((event.clientX - box.left) / box.width) * WIDTH;
    return Math.min(COLS - 1, Math.max(0, Math.floor((x - SIDE) / CELL)));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    finger.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    setAim(columnAt(event));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' ? event.isPrimary : event.pointerId === finger.current) setAim(columnAt(event));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== finger.current) return;
    finger.current = null;
    // The browser may send a click after this for the same touch.
    ignoreClicksUntil.current = event.timeStamp + 400;
    const col = columnAt(event);
    if (event.pointerType !== 'mouse') setAim(null);
    if (col !== null) onDrop(col);
  };
  const onPointerCancel = () => {
    finger.current = null;
    setAim(null);
  };

  /* ---------------- keyboard: one column takes Tab, arrows move ---------------- */

  const [keyCol, setKeyCol] = useState(3);
  const [keyed, setKeyed] = useState(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let to: number;
    if (event.key === 'ArrowLeft') to = (keyCol + COLS - 1) % COLS;
    else if (event.key === 'ArrowRight') to = (keyCol + 1) % COLS;
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = COLS - 1;
    else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!event.repeat) onDrop(keyCol);
      return;
    } else return;
    event.preventDefault();
    setKeyCol(to);
    buttons.current[to]?.focus();
  };

  /* ---------------- discs that have just left the board ---------------- */

  const [before, setBefore] = useState({ discs, game });
  const [leaving, setLeaving] = useState<{ discs: readonly PlacedDisc[]; way: 'up' | 'down' }>({ discs: [], way: 'up' });
  if (before.discs !== discs) {
    const here = new Set(discs.map((d) => d.id));
    const gone = before.discs.filter((d) => !here.has(d.id));
    setBefore({ discs, game });
    if (motion && gone.length > 0) setLeaving({ discs: gone, way: before.game === game ? 'up' : 'down' });
  }
  useEffect(() => {
    if (leaving.discs.length === 0) return;
    const t = setTimeout(() => setLeaving({ discs: [], way: 'up' }), leaving.way === 'up' ? 240 : 640);
    return () => clearTimeout(t);
  }, [leaving]);

  /* ---------------- drawing ---------------- */

  const target = open ? (aim ?? (keyed ? keyCol : null) ?? hint) : computerAim;
  const targetRow = target === null ? -1 : landingRow(board, target);
  const winOrder = useMemo(() => new Map(winLine.map((cell, i) => [cell, i])), [winLine]);
  const won = winLine.length > 0;
  const colors = ['', names[0], names[1]];

  const label = (col: number): string => {
    const stack: string[] = [];
    for (let row = 0; row < ROWS; row++) {
      const cell = board[cellAt(col, row)];
      if (cell !== 0) stack.push(colors[cell]);
    }
    const inside = stack.length === 0 ? 'empty' : `from the bottom: ${stack.join(', ')}`;
    return `Column ${col + 1}, ${inside}${stack.length === ROWS ? ', full' : ''}${hint === col ? ', suggested' : ''}`;
  };

  return (
    <div
      ref={area}
      className={`board ${open ? 'is-open' : ''}`}
      role="group"
      aria-label="Board"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse' && finger.current === null) setAim(null); }}
      onKeyDown={onKeyDown}
    >
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="rack" x1="0" y1="0" x2="0.25" y2="1">
            <stop offset="0" className="rack-top" />
            <stop offset="1" className="rack-bottom" />
          </linearGradient>
          <linearGradient id="hole-edge" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#000" stopOpacity="0.42" />
            <stop offset="0.45" stopColor="#000" stopOpacity="0.12" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.4" />
          </linearGradient>
          <clipPath id="board-clip"><rect x="0" y={-60} width={WIDTH} height={HEIGHT + 60} /></clipPath>
        </defs>

        {/* The feet, and the back of the board seen through the holes. */}
        <path className="feet" d={rounded(30, RACK_BOTTOM - 40, 118, 68, 16) + rounded(WIDTH - 148, RACK_BOTTOM - 40, 118, 68, 16)} />
        <path className="back" d={rounded(12, RACK_TOP + 10, WIDTH - 24, RACK_BOTTOM - RACK_TOP - 20, 28)} />

        <g clipPath="url(#board-clip)">
          {open && target !== null && targetRow >= 0 && (
            <g transform={`translate(${xOf(target)} ${yOf(targetRow)})`} className={`landing ${target === hint && aim === null ? 'is-hint' : ''}`}>
              <circle r="33" className={hand === 1 ? 'red-line' : 'yellow-line'} />
            </g>
          )}
          {leaving.discs.map((d) => <LeavingDisc key={`out-${d.id}`} disc={d} way={leaving.way} />)}
          {discs.map((d, i) => (
            <DroppedDisc
              key={d.id}
              disc={d}
              falls={motion && i >= dropFrom}
              dim={won && !winOrder.has(d.cell)}
              wins={winOrder.get(d.cell) ?? -1}
            />
          ))}
          {hand !== null && (
            <g
              className={`hand ${motion ? 'moves' : ''} ${targetRow < 0 && target !== null ? 'no-room' : ''}`}
              style={{ transform: `translate(${xOf(target ?? 3)}px, ${HAND_Y}px)` }}
            >
              <g key={discs.length} className={motion ? 'pops' : undefined}>
                <use href={`#disc-${hand}`} />
              </g>
            </g>
          )}
        </g>

        <path className="rack" d={RACK} fillRule="evenodd" />
        {target !== null && (open || computerAim !== null) && <path className="strip" d={strip(target)} fillRule="evenodd" />}
        {holes.map((h, i) => <circle key={i} className="hole-edge" cx={h.x} cy={h.y} r={HOLE} />)}
        <path className="shine" d={`M36 ${RACK_TOP + 3}H${WIDTH - 36}`} />
        {winLine.map((cell, i) => (
          <circle
            key={cell} className="win-ring" cx={xOf(colOf(cell))} cy={yOf(rowOf(cell))} r={HOLE}
            style={{ animationDelay: `${i * 90}ms` }}
          />
        ))}
      </svg>

      <div className="columns">
        {Array.from({ length: COLS }, (_, col) => (
          <button
            key={col}
            ref={(el) => { buttons.current[col] = el; }}
            type="button"
            className="column"
            style={{ left: percent(SIDE + col * CELL), width: percent(CELL) }}
            tabIndex={col === keyCol ? 0 : -1}
            aria-label={label(col)}
            aria-disabled={!open || board[cellAt(col, ROWS - 1)] !== 0}
            onFocus={(e) => { setKeyCol(col); setKeyed(e.currentTarget.matches(':focus-visible')); }}
            onBlur={() => setKeyed(false)}
            onClick={(e) => { if (e.timeStamp > ignoreClicksUntil.current) onDrop(col); }}
          />
        ))}
      </div>
    </div>
  );
}
