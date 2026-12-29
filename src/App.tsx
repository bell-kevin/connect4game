import { useCallback, useEffect, useReducer, useState } from 'react';
import { HelpDialog } from './components/HelpDialog.tsx';
import { OnlineDialog } from './components/OnlineDialogs.tsx';
import type { DialogName } from './components/Page.tsx';
import { PastGamesDialog } from './components/PastGamesDialog.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import { useMotion } from './hooks/useMotion.ts';
import { LocalGame } from './LocalGame.tsx';
import { pastGames, reduce } from './lib/match.ts';
import type { PastGame } from './lib/match.ts';
import { SAVE_KEY, readSaved } from './lib/saved.ts';
import type { Settings } from './lib/saved.ts';
import { load, save } from './lib/storage.ts';
import { NAME_KEY, OnlineGame, savedRoom } from './online/onlineGame.ts';
import { STRAIGHT_BACK_MS, codeInLink } from './online/room.ts';
import { OnlineScreen } from './OnlineScreen.tsx';

const myName = (): string => {
  const name = load(NAME_KEY);
  return typeof name === 'string' ? name : '';
};

/** Straight into a game when the page was opened from a link, or was in one a moment ago. */
function firstOnline(file: (game: PastGame) => void): OnlineGame | null {
  const code = codeInLink(window.location.href);
  if (code) return OnlineGame.join(code, myName(), file);
  const room = savedRoom();
  return room && Date.now() - room.at < STRAIGHT_BACK_MS ? new OnlineGame(room, file) : null;
}

export default function App() {
  const [first] = useState(() => readSaved(load(SAVE_KEY)));
  const [settings, setSettings] = useState<Settings>(first.settings);
  const [match, dispatch] = useReducer(reduce, first.match);
  const [dialog, setDialog] = useState<DialogName>(null);
  const file = useCallback((game: PastGame) => dispatch({ type: 'file', game }), []);
  const [online, setOnline] = useState<OnlineGame | null>(() => firstOnline(file));
  const motion = useMotion();
  const close = () => setDialog(null);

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

  useEffect(() => online?.start(), [online]);

  const goOnline = (game: OnlineGame, then: DialogName) => {
    setOnline(game);
    setDialog(then);
  };

  const leave = () => {
    online?.leave();
    setOnline(null);
    close();
    // Reloading the page shouldn't call the other player again.
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  };

  const shared = { settings, motion, dialog, setDialog };
  return (
    <>
      {online ? (
        <OnlineScreen key={online.snapshot().code} game={online} onLeave={leave} {...shared} />
      ) : (
        <LocalGame match={match} dispatch={dispatch} {...shared} />
      )}

      {dialog === 'online' && !online && (
        <OnlineDialog
          name={myName()} saved={savedRoom()} onClose={close}
          onHost={(name) => { save(NAME_KEY, name); goOnline(OnlineGame.host(name, file), 'invite'); }}
          onJoin={(code, name) => { save(NAME_KEY, name); goOnline(OnlineGame.join(code, name, file), null); }}
          onReturn={(room) => goOnline(new OnlineGame(room, file), null)}
        />
      )}
      {dialog === 'past' && <PastGamesDialog games={pastGames(match)} onClose={close} onClear={() => dispatch({ type: 'clearPast' })} />}
      {dialog === 'help' && <HelpDialog onClose={close} />}
      {dialog === 'settings' && <SettingsDialog settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} onClose={close} />}
    </>
  );
}
