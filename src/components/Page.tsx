import type { ReactNode } from 'react';
import type { Player } from '../engine/rules.ts';
import type { Settings } from '../lib/saved.ts';
import { DiscIcon, DiscShapes } from './Disc.tsx';
import { GearIcon, HelpIcon, HistoryIcon } from './Icons.tsx';

export type DialogName = 'new' | 'players' | 'past' | 'help' | 'settings' | 'replay' | 'online' | 'invite' | 'leave' | null;

/** What both ways of playing get from the app around them. */
export interface ScreenProps {
  settings: Settings;
  motion: boolean;
  dialog: DialogName;
  setDialog: (name: DialogName) => void;
}

interface PageProps {
  /** Whose color tints the page. */
  turn: Player | null;
  /** Read out to people who use a screen reader. */
  spoken: string;
  onOpen: (name: DialogName) => void;
  children: ReactNode;
}

/** The bar on top and the space for the game. */
export function Page({ turn, spoken, onOpen, children }: PageProps) {
  return (
    <div className="app" data-turn={turn ?? undefined}>
      <DiscShapes />
      <header className="topbar">
        <h1 className="brand"><DiscIcon player={1} /><DiscIcon player={2} />Connect 4</h1>
        <nav aria-label="Menu">
          <button type="button" className="icon-button" onClick={() => onOpen('past')} aria-label="Past games"><HistoryIcon /></button>
          <button type="button" className="icon-button" onClick={() => onOpen('help')} aria-label="How to play"><HelpIcon /></button>
          <button type="button" className="icon-button" onClick={() => onOpen('settings')} aria-label="Settings"><GearIcon /></button>
        </nav>
      </header>
      <main className="layout">{children}</main>
      <p className="sr-only" aria-live="polite">{spoken}</p>
    </div>
  );
}

interface CardProps {
  player: Player;
  active: boolean;
  name: string;
  about: string;
  score: number;
  /** What tapping the card does. */
  action: string;
  /** In an online game: whether the other player has the game open. */
  here?: boolean;
  onClick: () => void;
}

export function PlayerCard({ player, active, name, about, score, action, here, onClick }: CardProps) {
  return (
    <button type="button" className={`player is-${player} ${active ? 'active' : ''}`} onClick={onClick}>
      <DiscIcon player={player} />
      <span className="player-text">
        <span className="player-name">{name}</span>{' '}
        <span className="player-sub">{here !== undefined && <i className={`dot ${here ? 'is-here' : ''}`} aria-hidden="true" />}{about}</span>
      </span>{' '}
      <span className="player-score">{score}</span>
      <span className="sr-only"> won. {action}</span>
    </button>
  );
}
