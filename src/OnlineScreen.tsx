import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Board } from './components/Board.tsx';
import type { PlacedDisc } from './components/Board.tsx';
import { Confetti } from './components/Confetti.tsx';
import { AgainIcon, LeaveIcon, PlayIcon, SendIcon, UndoIcon } from './components/Icons.tsx';
import { InviteDialog, LeaveDialog, YouDialog } from './components/OnlineDialogs.tsx';
import { Page, PlayerCard } from './components/Page.tsx';
import type { ScreenProps } from './components/Page.tsx';
import { ReplayDialog } from './components/PastGamesDialog.tsx';
import { cellOfMove, other, rowOf } from './engine/rules.ts';
import type { Player } from './engine/rules.ts';
import { useWakeLock } from './hooks/useWakeLock.ts';
import { fallMs } from './lib/drop.ts';
import { buzz, playClear, playCue, playDraw, playLanding, playLoss, playWin } from './lib/sound.ts';
import { save } from './lib/storage.ts';
import { NAME_KEY } from './online/onlineGame.ts';
import type { OnlineGame, View } from './online/onlineGame.ts';
import { lastMover, spacedCode } from './online/room.ts';

/** What's going on with the connection and the other player, in one line. */
function presence(v: View, Them: string, them: string, settled: boolean): string {
  if (!v.linked && v.trouble === 'browser') return "This browser can't play online. Try an up-to-date Chrome, Safari, Firefox or Edge.";
  if (!v.linked && v.trouble === 'server') {
    return v.met
      ? "You're offline. The game is safe, and this keeps trying."
      : "Can't reach the free connection service. Check your internet connection. This keeps trying.";
  }
  if (!v.met) {
    if (v.me === 1) return 'It starts when they open your link.';
    if (v.trouble === 'nobody') return `Game ${spacedCode(v.code)} isn't answering. Ask them to open it on their phone. This keeps trying.`;
    if (v.trouble === 'blocked') return "The two phones can't reach each other yet. This keeps trying another way.";
    return 'Connecting to the other phone.';
  }
  if (!v.linked) return `${Them} is away. The game is safe and waits for them.`;
  if (!v.theyAreHere) return `${Them} is looking at something else. The game waits.`;
  if (settled && v.theyWantMore && !v.iWantMore) return `${Them} wants to play again.`;
  if (settled && v.iWantMore) return `Waiting for ${them} to play again too.`;
  if (v.refused) return `${Them} said no to taking that back.`;
  if (v.asking) return `Asked ${them} if you can take it back.`;
  return `${Them} is here.`;
}

function goodbye(v: View, Them: string): { title: string; text: string } | null {
  const holder = v.holder || 'Someone';
  switch (v.ended) {
    case 'left': return { title: `${Them} left the game`, text: "The games you've finished are in Past games." };
    case 'elsewhere': return { title: 'This game is open in another tab', text: 'Go back to that one, or play here instead.' };
    case 'full': return { title: 'This game has two players already', text: 'Ask for a link of your own, or start a new game.' };
    case 'taken': return { title: `${holder} is playing this game`, text: `They aren't here right now. If that's you, on another phone or browser, you can go on here.` };
    case 'version': return { title: 'The two phones have different versions', text: 'Reload the page on both, then open the link again.' };
    default: return null;
  }
}

/** One player's side of a game against someone on another device. */
export function OnlineScreen({ game, onLeave, settings, motion, dialog, setDialog }: ScreenProps & {
  game: OnlineGame;
  onLeave: () => void;
}) {
  const view = useSyncExternalStore(game.subscribe, game.snapshot);
  const { me, table, state, starter, score, met, ended } = view;
  const { board, toMove, over, winner, line } = state;
  const theirSeat = other(me);
  const Them = view.names[theirSeat - 1] || 'Your friend';
  const them = view.names[theirSeat - 1] || 'your friend';
  const mine = view.names[me - 1];

  /* ---------------- discs that have just been dropped, here or there ---------------- */

  const [shown, setShown] = useState({ table, from: table.moves.length, falling: false });
  if (shown.table !== table) {
    const same = shown.table.game === table.game;
    const from = same ? Math.min(shown.table.moves.length, table.moves.length) : 0;
    setShown({ table, from, falling: table.moves.length > from });
  }
  const { falling } = shown;
  const settled = over && !falling;
  const open = met && !ended && !over && !falling && toMove === me;

  const { moves } = table;
  const discs = useMemo(
    () => moves.map((_, i): PlacedDisc => ({
      id: `${table.game}-${i}-${cellOfMove(moves, i)}`,
      cell: cellOfMove(moves, i),
      player: i % 2 === 0 ? starter : other(starter),
    })),
    [moves, table.game, starter],
  );

  const [party, setParty] = useState<Player | null>(null);
  useEffect(() => {
    if (!falling) return;
    const row = rowOf(cellOfMove(moves, moves.length - 1));
    const t = window.setTimeout(() => {
      setShown((s) => ({ ...s, falling: false }));
      if (settings.sound) playLanding(row);
      const mineNext = !over && toMove === me;
      if (settings.vibration) buzz(winner ? [15, 70, 40, 50, 40, 50, 90] : mineNext ? [25, 60, 25] : 12);
      if (!over) return;
      if (settings.sound) window.setTimeout(winner === null ? playDraw : winner === me ? playWin : playLoss, 220);
      if (winner === me && motion) setParty(winner);
    }, motion ? fallMs(row) : 0);
    return () => clearTimeout(t);
  }, [falling, moves, over, toMove, winner, me, motion, settings.sound, settings.vibration]);

  /** The old discs fall out when the next game starts. */
  const before = useRef({ game: table.game, discs: moves.length, met });
  useEffect(() => {
    const was = before.current;
    before.current = { game: table.game, discs: moves.length, met };
    if (was.game !== table.game && was.discs > 0 && motion && settings.sound) playClear(was.discs);
    if (!was.met && met) {
      if (settings.sound) playCue();
      if (settings.vibration) buzz([25, 60, 25]);
    }
  }, [table.game, moves.length, met, motion, settings.sound, settings.vibration]);

  useWakeLock(!ended && !over, `${met} ${moves.length} ${table.game}`);

  /* ---------------- buttons ---------------- */

  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2200);
    return () => clearTimeout(t);
  }, [notice]);

  const play = (col: number) => {
    if (!open) return;
    if (game.play(col)) {
      setNotice(null);
      return;
    }
    setNotice({ text: `Column ${col + 1} is full`, id: Date.now() });
    if (settings.vibration) buzz([20, 40, 20]);
  };

  // The box with the link has done its job once they're in.
  const box = dialog === 'invite' && (met || ended) ? null : dialog;

  const playRef = useRef(play);
  useEffect(() => { playRef.current = play; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (box !== null || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (event.key >= '1' && event.key <= '7' && event.key.length === 1) playRef.current(Number(event.key) - 1);
      else if (event.key === '?') setDialog('help');
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [box, setDialog]);

  const leave = () => (met && !ended && !over ? setDialog('leave') : onLeave());

  /* ---------------- words ---------------- */

  // While a disc is falling, the turn still belongs to whoever dropped it.
  const mover = falling && !over ? other(toMove) : toMove;
  const turn: Player | null = !met || ended ? null : settled ? winner : mover;
  const theirTurn = view.names[theirSeat - 1] ? `${Them}'s turn` : 'Their turn';
  const bye = goodbye(view, Them);
  const result = winner === null ? "It's a draw!" : winner === me ? 'You win!' : `${Them} wins`;

  let status: string;
  if (bye) status = bye.title;
  else if (notice) status = notice.text;
  else if (!met) status = me === 1 ? 'Waiting for a player' : 'Joining the game';
  else if (settled) status = result;
  else status = mover === me ? 'Your turn' : theirTurn;

  const last = lastMover(table);
  const said = last === null ? '' : `${last === me ? 'You' : Them} dropped in column ${moves[moves.length - 1] + 1}. `;
  const spoken = !met || ended ? status : over ? said + result : said + (toMove === me ? 'Your turn.' : `${theirTurn}.`);

  const title = ended ? null : !met ? 'Waiting for a player' : over ? result : toMove === me ? 'Your turn' : theirTurn;
  useEffect(() => {
    const usual = document.title;
    if (title) document.title = `${title} - Connect 4`;
    return () => { document.title = usual; };
  }, [title]);

  const about = (p: Player): string => {
    if (settled && winner === p) return 'Winner';
    if (settled && winner === null) return 'Draw';
    if (p === me) return turn === me ? 'Your turn' : mine || 'Add your name';
    if (!met) return 'Not here yet';
    if (!view.theyAreHere) return 'Away';
    return turn === p ? 'Their turn' : 'Here';
  };
  const card = (p: Player) => (
    <PlayerCard
      player={p} active={turn === p} name={p === me ? 'You' : met ? Them : 'Waiting'} about={about(p)} score={score[p - 1]}
      action="Your online game" here={p === me ? undefined : view.theyAreHere}
      onClick={() => setDialog(!met && me === 1 ? 'invite' : 'players')}
    />
  );
  const finishedGame = over ? {
    at: 0, mode: 'online' as const, level: 2 as const, names: view.names, you: me, starter, moves, winner,
  } : null;

  return (
    <>
      <Page turn={turn} onOpen={setDialog} spoken={notice ? notice.text : spoken}>
        <section className="players" aria-label="Players">
          {card(1)}
          {card(2)}
        </section>

        <section className="board-area">
          <div className="board-fit">
            <Board
              board={board}
              discs={discs}
              game={table.game}
              dropFrom={shown.from}
              hand={!met || ended || over || falling ? null : toMove}
              open={open}
              computerAim={null}
              hint={null}
              winLine={settled ? line : []}
              motion={motion}
              names={me === 1 ? ['You', Them] : [Them, 'You']}
              onDrop={play}
            />
          </div>
          {party && settled && <Confetti player={party} />}
        </section>

        <section className="controls" aria-label="Controls">
          <p className={`status ${settled || bye ? 'done' : ''} ${notice ? 'shake' : ''}`} key={notice?.id ?? 'status'}>{status}</p>
          <p className="presence" role="status">
            {bye ? bye.text : <><i className={`dot ${view.theyAreHere ? 'is-here' : ''}`} aria-hidden="true" />{presence(view, Them, them, settled)}</>}
          </p>

          {!bye && view.asked && !falling ? (
            <div className="question" role="group" aria-labelledby="asked">
              <p id="asked">{Them} wants to take back the last disc.</p>
              <div className="actions">
                <button type="button" className="action" onClick={() => game.answerBack(false)}><span>No</span></button>
                <button type="button" className="action primary" onClick={() => game.answerBack(true)}><UndoIcon /><span>Let them</span></button>
              </div>
            </div>
          ) : (
            <div className="actions">
              {(ended === 'elsewhere' || ended === 'taken') && (
                <button type="button" className="action primary" onClick={() => game.playHere()}><PlayIcon /><span>Play here</span></button>
              )}
              {ended === 'version' && (
                <button type="button" className="action primary" onClick={() => window.location.reload()}><AgainIcon /><span>Reload</span></button>
              )}
              {!bye && !met && me === 1 && (
                <button type="button" className="action primary" onClick={() => setDialog('invite')}><SendIcon /><span>Send link</span></button>
              )}
              {!bye && met && !settled && (
                <button type="button" className="action" onClick={() => game.askBack()} disabled={!view.canAsk || view.asking || view.refused || falling}>
                  <UndoIcon /><span>{view.asking ? 'Asked' : 'Undo'}</span>
                </button>
              )}
              {settled && (
                <button type="button" className="action" onClick={() => setDialog('replay')}><PlayIcon /><span>Replay</span></button>
              )}
              <button type="button" className={`action ${ended === 'left' || ended === 'full' ? 'primary' : ''}`} onClick={leave}>
                <LeaveIcon /><span>{ended === 'left' || ended === 'full' ? 'Done' : 'Leave'}</span>
              </button>
              {!bye && settled && (
                <button type="button" className="action primary" onClick={() => game.again()} disabled={view.iWantMore}>
                  <AgainIcon /><span>{view.iWantMore ? 'Waiting' : 'Play again'}</span>
                </button>
              )}
            </div>
          )}
        </section>
      </Page>

      {box === 'invite' && <InviteDialog code={view.code} onClose={() => setDialog(null)} onCancel={onLeave} />}
      {box === 'leave' && <LeaveDialog them={them} onStay={() => setDialog(null)} onLeave={onLeave} />}
      {box === 'players' && (
        <YouDialog
          name={mine} code={view.code} path={view.linked ? view.path : null} onClose={() => setDialog(null)}
          onSave={(name) => { save(NAME_KEY, name); game.rename(name); setDialog(null); }}
        />
      )}
      {box === 'replay' && finishedGame && <ReplayDialog game={finishedGame} onClose={() => setDialog(null)} />}
    </>
  );
}
