import { useState } from 'react';
import type { FormEvent } from 'react';
import { LEVELS } from '../engine/ai.ts';
import type { Level } from '../engine/ai.ts';
import { other } from '../engine/rules.ts';
import type { Player } from '../engine/rules.ts';
import { MAX_NAME, displayNames, shownScore } from '../lib/match.ts';
import type { Match, Mode } from '../lib/match.ts';
import { Dialog } from './Dialog.tsx';
import { DiscIcon } from './Disc.tsx';

export interface NewGame {
  mode: Mode;
  level: Level;
  names: [string, string];
  starter: Player;
}

type Names = [string, string];

function NameFields({ names, onChange }: { names: Names; onChange: (names: Names) => void }) {
  return (
    <fieldset className="field">
      <legend>Names, if you like</legend>
      {([1, 2] as const).map((p) => (
        <label className="name" key={p}>
          <DiscIcon player={p} />
          <input
            type="text" value={names[p - 1]} maxLength={MAX_NAME} placeholder={p === 1 ? 'Red' : 'Yellow'}
            aria-label={p === 1 ? "Red player's name" : "Yellow player's name"}
            autoComplete="off" autoCapitalize="words" spellCheck={false} enterKeyHint="done"
            onChange={(e) => onChange(p === 1 ? [e.target.value, names[1]] : [names[0], e.target.value])}
          />
        </label>
      ))}
    </fieldset>
  );
}

function ScoreLine({ match, onReset }: { match: Match; onReset: () => void }) {
  const [red, yellow] = shownScore(match);
  if (red + yellow === 0) return null;
  return (
    <p className="score-line">
      <span>The score is {red} to {yellow}.</span>
      <button type="button" className="link-button" onClick={onReset}>Start it over</button>
    </p>
  );
}

/** Changes the players' names without touching the game on the board. */
export function PlayersDialog({ match, onClose, onSave, onResetScore }: {
  match: Match;
  onClose: () => void;
  onSave: (names: Names) => void;
  onResetScore: () => void;
}) {
  const [names, setNames] = useState<Names>([match.names[0], match.names[1]]);
  return (
    <Dialog title="Players" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); onSave(names); }}>
        <NameFields names={names} onChange={setNames} />
        <ScoreLine match={match} onReset={onResetScore} />
        <button type="submit" className="button primary wide">Save</button>
      </form>
    </Dialog>
  );
}

interface Props {
  match: Match;
  unfinished: boolean;
  onClose: () => void;
  onStart: (choice: NewGame) => void;
  onResetScore: () => void;
  onOnline: () => void;
}

export function NewGameDialog({ match, unfinished, onClose, onStart, onResetScore, onOnline }: Props) {
  const [mode, setMode] = useState<Mode>(match.mode);
  const [level, setLevel] = useState<Level>(match.level);
  const [names, setNames] = useState<Names>([match.names[0], match.names[1]]);
  // Players take turns going first, unless they pick otherwise here.
  const [starter, setStarter] = useState<Player>(match.moves.length > 0 ? other(match.starter) : match.starter);
  const shown = displayNames({ mode, names });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onStart({ mode, level, names, starter });
  };

  return (
    <Dialog title="New game" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="segmented" role="group" aria-label="Who's playing">
          <button type="button" aria-pressed={mode === 'two'} onClick={() => setMode('two')}>Two players</button>
          <button type="button" aria-pressed={mode === 'computer'} onClick={() => setMode('computer')}>Computer</button>
        </div>

        {mode === 'two' ? (
          <NameFields names={names} onChange={setNames} />
        ) : (
          <fieldset className="field">
            <legend>How good should it be?</legend>
            <div className="levels">
              {LEVELS.map((l) => (
                <button key={l.level} type="button" className="level" aria-pressed={level === l.level} onClick={() => setLevel(l.level)}>
                  <strong>{l.name}</strong>
                  <span>{l.about}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset className="field">
          <legend>Who goes first?</legend>
          <div className="segmented">
            {([1, 2] as const).map((p) => (
              <button key={p} type="button" aria-pressed={starter === p} onClick={() => setStarter(p)}>
                <DiscIcon player={p} /><span className="clip">{shown[p - 1].trim()}</span>
              </button>
            ))}
          </div>
        </fieldset>

        {mode === match.mode && <ScoreLine match={match} onReset={onResetScore} />}
        <button type="submit" className="button primary wide">Start</button>
        {unfinished && <p className="note">The game on the board now won't count.</p>}
        <button type="button" className="link-button centered" onClick={onOnline}>Play online, each on your own phone</button>
      </form>
    </Dialog>
  );
}
