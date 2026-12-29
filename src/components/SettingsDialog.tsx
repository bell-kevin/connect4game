import { canVibrate } from '../lib/sound.ts';
import type { Settings, Theme } from '../lib/saved.ts';
import { Dialog } from './Dialog.tsx';

const THEMES: { theme: Theme; name: string }[] = [
  { theme: 'system', name: 'Automatic' },
  { theme: 'light', name: 'Light' },
  { theme: 'dark', name: 'Dark' },
];

interface Props {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

export function SettingsDialog({ settings, onChange, onClose }: Props) {
  const toggle = (key: 'sound' | 'vibration', name: string) => (
    <label className="switch">
      <span>{name}</span>
      <input type="checkbox" role="switch" checked={settings[key]} onChange={(e) => onChange({ [key]: e.target.checked })} />
    </label>
  );
  return (
    <Dialog title="Settings" onClose={onClose}>
      {toggle('sound', 'Sounds')}
      {canVibrate && toggle('vibration', 'Vibration')}
      <fieldset className="field">
        <legend>Light or dark</legend>
        <div className="segmented">
          {THEMES.map(({ theme, name }) => (
            <button key={theme} type="button" aria-pressed={settings.theme === theme} onClick={() => onChange({ theme })}>{name}</button>
          ))}
        </div>
      </fieldset>
      <p className="note">
        Free and open source, with no ads and no tracking. Your games stay on this device, except that an online game is also on the other player's.{' '}
        <a href="https://github.com/bell-kevin/connect4game" target="_blank" rel="noreferrer">See the code</a>
      </p>
    </Dialog>
  );
}
