import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Board } from './components/Board.tsx';
import type { PlacedDisc } from './components/Board.tsx';
import { Confetti } from './components/Confetti.tsx';
import { DiscIcon, DiscShapes } from './components/Disc.tsx';
import { HelpDialog } from './components/HelpDialog.tsx';
import {
  AgainIcon, GearIcon, HelpIcon, HintIcon, HistoryIcon, PlayIcon, PlusIcon, RedoIcon, UndoIcon,
} from './components/Icons.tsx';
import { NewGameDialog, PlayersDialog } from './components/NewGameDialog.tsx';
import type { NewGame } from './components/NewGameDialog.tsx';
import { PastGamesDialog, ReplayDialog } from './components/PastGamesDialog.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import { LEVELS } from './engine/ai.ts';
import { cellOfMove, landingRow, other } from './engine/rules.ts';
import type { Player } from './engine/rules.ts';
import { useMotion } from './hooks/useMotion.ts';
import { useWakeLock } from './hooks/useWakeLock.ts';
import { AiClient } from './lib/aiClient.ts';
import { fallMs } from './lib/drop.ts';
import {
  COMPUTER, displayNames, finished, pastGames, redoTarget, reduce, shownScore, statesOf, undoTarget,
} from './lib/match.ts';
import { SAVE_KEY, readSaved } from './lib/saved.ts';
import type { Settings } from './lib/saved.ts';
import { buzz, playClear, playDraw, playLanding, playLoss, playWin } from './lib/sound.ts';
import { load, save } from './lib/storage.ts';

type DialogName = 'new' | 'players' | 'past' | 'help' | 'settings' | 'replay' | null;

const THINK_MS = 1000;
/** The computer never answers faster than this, so its move is easy to follow. */
const PAUSE_MS = 550;

export default function App() {
  const [first] = useState(() => readSaved(load(SAVE_KEY)));
  const [settings, setSettings] = useState<Settings>(first.settings);
  const [match, dispatch] = useReducer(reduce, first.match);
  const [dialog, setDialog] = useState<DialogName>(null);
  /** True from the moment a disc is let go until it lands. Nobody can drop another one meanwhile. */
  const [falling, setFalling] = useState(false);
  const [dropFrom, setDropFrom] = useState(first.match.position);
  const [computerAim, setComputerAim] = useState<number | null>(null);
  const [hint, setHint] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);
  const [spoken, setSpoken] = useState('');
  const [party, setParty] = useState<Player | null>(null);
  const motion = useMotion();

  const states = useMemo(() => statesOf(match), [match]);
  const state = states[match.position];
  const { board, toMove, over, winner, line, count } = state;
  const names = displayNames(match);
  const score = shownScore(match);
  const alone = match.mode === 'computer';
  const computersTurn = alone && !over && toMove === COMPUTER;
  const open = !over && !computersTurn && !falling;
  const settled = over && !falling;
  const result = finished(match);

  const { moves, position, game, starter } = match;
  const discs = useMemo(
    () => moves.slice(0, position).map((_, i): PlacedDisc => ({
      id: `${game}-${i}-${cellOfMove(moves, i)}`,
      cell: cellOfMove(moves, i),
      player: i % 2 === 0 ? starter : other(starter),
    })),
    [moves, position, game, starter],
  );

  /* ---------------- keeping things ---------------- */

  useEffect(() => save(SAVE_KEY, { settings, match }), [settings, match]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
    // The browser's own bar follows the page. Without a choice here, it follows the device.
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
      const dark = settings.theme === 'system' ? meta.media.includes('dark') : settings.theme === 'dark';
      meta.content = dark ? '#0b1124' : '#edf2fc';
    });
  }, [settings.theme]);

  useWakeLock(!over && count > 0, match.moves);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2200);
    return () => clearTimeout(t);
  }, [notice]);

  /* ---------------- dropping a disc ---------------- */

  /** The timer of the disc that's falling, or 0. Set at once, so even two taps in the same instant drop one disc. */
  const landing = useRef(0);
  const ai = useRef<AiClient | null>(null);
  const hinter = useRef<AiClient | null>(null);

  const settle = useCallback(() => {
    clearTimeout(landing.current);
    landing.current = 0;
    hinter.current?.cancel();
    setFalling(false);
    setHint(null);
    setAsking(false);
    setParty(null);
    setNotice(null);
  }, []);

  const play = useCallback((col: number) => {
    const row = landingRow(board, col);
    if (over || landing.current !== 0) return;
    if (row < 0) {
      setNotice({ text: `Column ${col + 1} is full`, id: Date.now() });
      if (settings.vibration) buzz([20, 40, 20]);
      return;
    }
    const next = reduce(match, { type: 'play', col, at: Date.now() });
    const after = statesOf(next)[next.position];
    settle();
    dispatch({ type: 'play', col, at: next.endedAt });
    setDropFrom(match.position);
    setFalling(true);

    const who = alone ? (toMove === COMPUTER ? 'The computer' : 'You') : names[toMove - 1];
    const parts = [`${who} dropped in column ${col + 1}.`];
    if (after.winner) parts.push(alone ? (after.winner === COMPUTER ? 'The computer wins.' : 'You win!') : `${names[after.winner - 1]} wins!`);
    else if (after.over) parts.push("It's a draw.");
    else parts.push(alone ? (after.toMove === COMPUTER ? '' : 'Your turn.') : `${names[after.toMove - 1]}'s turn.`);
    setSpoken(parts.join(' ').trim());

    landing.current = window.setTimeout(() => {
      landing.current = 0;
      setFalling(false);
      if (settings.sound) playLanding(row);
      if (settings.vibration) buzz(after.winner ? [15, 70, 40, 50, 40, 50, 90] : 12);
      if (!after.over) return;
      const lost = alone && after.winner === COMPUTER;
      if (settings.sound) window.setTimeout(after.winner === null ? playDraw : lost ? playLoss : playWin, 220);
      if (after.winner && !lost && motion) setParty(after.winner);
    }, motion ? fallMs(row) : 0);
  }, [board, over, match, settle, alone, toMove, names, settings, motion]);

  useEffect(() => () => clearTimeout(landing.current), []);

  /* ---------------- the computer's turn ---------------- */

  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  });
  const waiting = computersTurn && !falling && dialog !== 'new';
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const timers: number[] = [];
    const wait = (ms: number) => new Promise((r) => { timers.push(window.setTimeout(r, ms)); });
    ai.current ??= new AiClient();
    const client = ai.current;
    void (async () => {
      const [col] = await Promise.all([client.request(board, COMPUTER, match.level, THINK_MS), wait(PAUSE_MS)]);
      if (stopped || col === null) return;
      setComputerAim(col);
      await wait(260);
      if (stopped) return;
      setComputerAim(null);
      playRef.current(col);
    })();
    return () => {
      stopped = true;
      timers.forEach((t) => clearTimeout(t));
      client.cancel();
      setComputerAim(null);
    };
  }, [waiting, board, match.level]);

  /* ---------------- buttons ---------------- */

  const canUndo = undoTarget(match, states) !== null;
  const canRedo = redoTarget(match, states) !== null;

  const undo = useCallback(() => {
    if (!canUndo) return;
    settle();
    dispatch({ type: 'undo' });
    setSpoken('Took back the last disc.');
  }, [canUndo, settle]);

  const redo = useCallback(() => {
    if (!canRedo || falling) return;
    settle();
    setDropFrom(match.position);
    dispatch({ type: 'redo' });
    setSpoken('Put the disc back.');
    if (settings.sound) playLanding(2);
  }, [canRedo, falling, settle, match.position, settings.sound]);

  const newBoard = (discsOut: number) => {
    settle();
    setDropFrom(0);
    if (discsOut > 0 && settings.sound && motion) playClear(discsOut);
  };

  const again = () => {
    newBoard(count);
    dispatch({ type: 'again' });
    const next = other(starter);
    setSpoken(alone && next === COMPUTER ? 'New game. The computer goes first.' : `New game. ${alone ? 'You go' : `${names[next - 1]} goes`} first.`);
  };

  const start = (choice: NewGame) => {
    newBoard(count);
    dispatch({ type: 'start', ...choice });
    setDialog(null);
    setSpoken('New game.');
  };

  const askHint = useCallback(() => {
    if (!open || asking) return;
    hinter.current ??= new AiClient();
    setAsking(true);
    void hinter.current.request(board, toMove, 4, 700).then((col) => {
      if (col === null) return;
      setAsking(false);
      setHint(col);
      setSpoken(`Try column ${col + 1}.`);
    });
  }, [open, asking, board, toMove]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (dialog !== null || event.altKey || event.repeat) return;
      const key = event.key.toLowerCase();
      const command = event.ctrlKey || event.metaKey;
      if (command ? key === 'z' && !event.shiftKey : key === 'u') undo();
      else if (command ? key === 'y' || (key === 'z' && event.shiftKey) : key === 'r') redo();
      else if (command) return;
      else if (key >= '1' && key <= '7' && key.length === 1) { if (open) play(Number(key) - 1); }
      else if (key === 'h' && alone) askHint();
      else if (key === 'n') setDialog('new');
      else if (key === '?') setDialog('help');
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, undo, redo, play, open, alone, askHint]);

  /* ---------------- words ---------------- */

  let status: string;
  if (notice) status = notice.text;
  else if (settled) status = winner === null ? "It's a draw!" : alone ? (winner === COMPUTER ? 'The computer wins' : 'You win!') : `${names[winner - 1]} wins!`;
  else if (hint !== null && open) status = `Try column ${hint + 1}`;
  else if (count === 0 && !computersTurn) status = 'Drop a disc in any column';
  else {
    // While a disc is falling, the turn still belongs to whoever dropped it.
    const mover = falling && !over ? other(toMove) : toMove;
    status = alone ? (mover === COMPUTER ? 'The computer is thinking' : 'Your turn') : `${names[mover - 1]}'s turn`;
  }

  const turn: Player | null = settled ? winner : falling && !over ? other(toMove) : toMove;

  const card = (p: Player) => {
    const active = turn === p;
    const goes = settled ? (winner === p ? 'Winner' : winner === null ? 'Draw' : '') : active ? (alone && p === COMPUTER ? 'Thinking' : 'Your turn') : '';
    const about = goes || (alone && p === COMPUTER ? LEVELS.find((l) => l.level === match.level)!.name : `Player ${p}`);
    return (
      <button
        type="button" className={`player is-${p} ${active ? 'active' : ''}`}
        onClick={() => setDialog(alone ? 'new' : 'players')}
      >
        <DiscIcon player={p} />
        <span className="player-text">
          <span className="player-name">{names[p - 1]}</span>{' '}
          <span className="player-sub">{about}</span>
        </span>{' '}
        <span className="player-score">{score[p - 1]}</span>
        <span className="sr-only"> won. Change players</span>
      </button>
    );
  };

  return (
    <div className="app" data-turn={turn ?? undefined}>
      <DiscShapes />
      <header className="topbar">
        <h1 className="brand"><DiscIcon player={1} /><DiscIcon player={2} />Connect 4</h1>
        <nav aria-label="Menu">
          <button type="button" className="icon-button" onClick={() => setDialog('past')} aria-label="Past games"><HistoryIcon /></button>
          <button type="button" className="icon-button" onClick={() => setDialog('help')} aria-label="How to play"><HelpIcon /></button>
          <button type="button" className="icon-button" onClick={() => setDialog('settings')} aria-label="Settings"><GearIcon /></button>
        </nav>
      </header>

      <main className="layout">
        <section className="players" aria-label="Players">
          {card(1)}
          {card(2)}
        </section>

        <section className="board-area">
          <div className="board-fit">
            <Board
              board={board}
              discs={discs}
              game={game}
              dropFrom={dropFrom}
              hand={over || falling ? null : toMove}
              open={open}
              computerAim={computerAim}
              hint={hint}
              winLine={settled ? line : []}
              motion={motion}
              names={names}
              onDrop={(col) => { if (open) play(col); }}
            />
          </div>
          {party && <Confetti player={party} />}
        </section>

        <section className="controls" aria-label="Controls">
          <p className={`status ${settled ? 'done' : ''} ${notice ? 'shake' : ''}`} key={notice?.id ?? 'status'}>{status}</p>
          <div className="actions">
            <button type="button" className="action" onClick={undo} disabled={!canUndo}><UndoIcon /><span>Undo</span></button>
            {settled ? (
              <>
                <button type="button" className="action" onClick={() => setDialog('replay')}><PlayIcon /><span>Replay</span></button>
                <button type="button" className="action primary" onClick={again}><AgainIcon /><span>Play again</span></button>
              </>
            ) : (
              <>
                <button type="button" className="action" onClick={redo} disabled={!canRedo || falling}><RedoIcon /><span>Redo</span></button>
                {alone && (
                  <button type="button" className={`action ${asking ? 'busy' : ''}`} onClick={askHint} disabled={!open || asking}><HintIcon /><span>Hint</span></button>
                )}
                <button type="button" className="action" onClick={() => setDialog('new')}><PlusIcon /><span>New game</span></button>
              </>
            )}
          </div>
        </section>
      </main>

      <p className="sr-only" aria-live="polite">{notice ? notice.text : spoken}</p>

      {dialog === 'new' && (
        <NewGameDialog
          match={match} unfinished={count > 0 && !over}
          onClose={() => setDialog(null)} onStart={start} onResetScore={() => dispatch({ type: 'resetScore' })}
        />
      )}
      {dialog === 'players' && (
        <PlayersDialog
          match={match} onClose={() => setDialog(null)} onResetScore={() => dispatch({ type: 'resetScore' })}
          onSave={(chosen) => { dispatch({ type: 'names', names: chosen }); setDialog(null); }}
        />
      )}
      {dialog === 'past' && (
        <PastGamesDialog games={pastGames(match)} onClose={() => setDialog(null)} onClear={() => dispatch({ type: 'clearPast' })} />
      )}
      {dialog === 'replay' && result && <ReplayDialog game={result} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <HelpDialog onClose={() => setDialog(null)} />}
      {dialog === 'settings' && (
        <SettingsDialog settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
